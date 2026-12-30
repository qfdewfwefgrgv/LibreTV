'use client';

import { create } from 'zustand';
import { api } from './client-api';
import {
  db,
  LOCAL_DATA_CHANGED_EVENT,
  type FavoriteEntry,
  type HistoryEntry,
  type ProgressEntry,
  type SearchHistoryEntry,
} from './db';
import { useAppStore } from './store';
import { SYNC_TOMBSTONE_TTL_MS, type SyncChange, type SyncKind, type SyncRow } from './sync-types';
import { WATCH_SKIP_CHANGED_EVENT, WATCH_SKIP_STORAGE_KEY } from './watch-skip';
import { USER_MEMORY_CHANGED_EVENT, USER_MEMORY_STORAGE_KEY } from './user-memory';
import { applyBookmarkRows, BOOKMARK_CHANGED_EVENT, BOOKMARK_SYNC_BATCH, collectBookmarkSnapshot } from './watch-bookmark-store';
import { applyWatchlistRows, collectWatchlistSnapshot, WATCHLIST_CHANGED_EVENT, WATCHLIST_SYNC_BATCH } from './watchlist-store';
import { diagnosticReason, recordDiagnostic } from './diagnostic-log';

/**
 * 账号云同步引擎：
 * - 本地仍是主存储（IndexedDB），登录后把本地全量快照提交给 /api/sync，
 *   服务端按记录做 LWW 合并后返回权威结果，客户端再对齐落盘；
 * - 历史/收藏/进度/搜索/设置变更后防抖推送，回到前台时按最小间隔拉取；
 * - 删除用墓碑（syncTombstones）传播，避免另一台设备把已删数据同步回来；
 * - 换账号登录时先清空本机账号数据，避免 A 的收藏/历史混进 B 的账号。
 */

const SETTINGS_ITEM_ID = 'app';
const SYNC_USER_KEY = 'libretv-sync-user';
const SYNC_SETTINGS_TS_KEY = 'libretv-sync-settings-ts';
const SYNC_LAST_AT_KEY = 'libretv-sync-last-at';
const SYNC_GAME_META_KEY = 'libretv-sync-game-ts-v1';

/** 同步到 kind='game' 的 localStorage 键（游戏存档 / 战绩 / 剧集跳过片头片尾设置） */
const SYNCED_LS_KEYS = [
  'jianghu.save.v1',
  'jianghu.gifts.v1',
  'libretv:xiangqi:puzzles:v1',
  'libretv:minesweeper:best:v1',
  'libretv:survivor:best:v1',
  'libretv:recent-games:v1',
  WATCH_SKIP_STORAGE_KEY,
  USER_MEMORY_STORAGE_KEY,
] as const;

type SyncedLsMeta = Record<string, { ts: number; hash: string }>;

function readLsSyncMeta(): SyncedLsMeta {
  const raw = lsGet(SYNC_GAME_META_KEY);
  if (!raw) return {};
  return parseRecord<SyncedLsMeta>(raw) ?? {};
}

function writeLsSyncMeta(meta: SyncedLsMeta): void {
  lsSet(SYNC_GAME_META_KEY, JSON.stringify(meta));
}

function simpleHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + ':' + str.length;
}
const MAX_PROGRESS_SYNC = 500;
const PUSH_DEBOUNCE_MS = 8000;
const PULL_MIN_INTERVAL_MS = 30_000;

export type SyncState = 'idle' | 'syncing' | 'synced' | 'error';

interface SyncStoreState {
  state: SyncState;
  /** 最近一次成功同步时间 */
  lastSyncAt: number | null;
  error: string | null;
  /** 当前身份是否支持云同步（访客不支持） */
  enabled: boolean;
  patch: (p: Partial<Omit<SyncStoreState, 'patch'>>) => void;
}

export const useSyncStore = create<SyncStoreState>((set) => ({
  state: 'idle',
  lastSyncAt: null,
  error: null,
  enabled: false,
  patch: (p) => set(p),
}));

const SYNCED_SETTING_KEYS = [
  'customAPIs',
  'selectedKeys',
  'envKeysSeen',
  'subscriptions',
  'liveSubscriptions',
  'liveSelectedUrls',
  'liveFavorites',
  'liveRecent',
  'yellowFilter',
  'adFilter',
  'doubanEnabled',
  'recommendSource',
  'recommendSourceTouched',
  'autoplayNext',
  'imageProxyMode',
  'imageProxyModeTouched',
  'customImageProxy',
] as const;

type StoreState = ReturnType<typeof useAppStore.getState>;
type SettingsSnapshot = Pick<StoreState, (typeof SYNCED_SETTING_KEYS)[number]>;

let identity: { userId: string; role: string } | null = null;
let syncing = false;
let pendingPush = false;
let applyingRemote = false;
let suppressSettingsDepth = 0;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let watchersStarted = false;

/**
 * 在 fn 执行期间不把 store 变化当作「用户改了设置」。
 * 用于部署者预置源/预置订阅的自动应用（applyEnvPresets）——那是设备本地的自动行为，
 * 不应刷新设置时间戳去覆盖账号里其他设备保存的配置。
 */
export async function withSettingsWatchSuppressed<T>(fn: () => Promise<T>): Promise<T> {
  suppressSettingsDepth++;
  try {
    return await fn();
  } finally {
    suppressSettingsDepth--;
  }
}

function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function lsSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 隐私模式等无法写入时忽略 */
  }
}

function parseRecord<T>(raw: string): T | null {
  try {
    const value = JSON.parse(raw) as T;
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

function collectSettings(): SettingsSnapshot {
  const s = useAppStore.getState();
  return {
    customAPIs: s.customAPIs,
    selectedKeys: s.selectedKeys,
    envKeysSeen: s.envKeysSeen,
    subscriptions: s.subscriptions,
    liveSubscriptions: s.liveSubscriptions,
    liveSelectedUrls: s.liveSelectedUrls,
    liveFavorites: s.liveFavorites,
    liveRecent: s.liveRecent,
    yellowFilter: s.yellowFilter,
    adFilter: s.adFilter,
    doubanEnabled: s.doubanEnabled,
    recommendSource: s.recommendSource,
    recommendSourceTouched: s.recommendSourceTouched,
    autoplayNext: s.autoplayNext,
    imageProxyMode: s.imageProxyMode,
    imageProxyModeTouched: s.imageProxyModeTouched,
    customImageProxy: s.customImageProxy,
  };
}

/**
 * 设置快照的修改时间。首次启用同步时，若本机已有配置（源/订阅/直播源/收藏）
 * 视为一次本地变更，避免被服务端上的旧配置覆盖；本机为空则返回 0，让服务端配置胜出。
 */
function getSettingsUpdatedAt(): number {
  const raw = Number(lsGet(SYNC_SETTINGS_TS_KEY) || '0');
  if (Number.isFinite(raw) && raw > 0) return raw;
  const s = useAppStore.getState();
  const hasLocal =
    s.customAPIs.length > 0 ||
    s.subscriptions.length > 0 ||
    s.liveSubscriptions.length > 0 ||
    s.liveFavorites.length > 0 ||
    s.selectedKeys.length > 0;
  if (hasLocal) {
    const now = Date.now();
    lsSet(SYNC_SETTINGS_TS_KEY, String(now));
    return now;
  }
  return 0;
}

function applySettingsSnapshot(snap: Partial<SettingsSnapshot>): void {
  const patch: Partial<SettingsSnapshot> = {};
  if (Array.isArray(snap.customAPIs)) {
    patch.customAPIs = snap.customAPIs.filter(
      (x) => x && typeof x === 'object' && typeof x.key === 'string' && typeof x.url === 'string'
    );
  }
  if (Array.isArray(snap.selectedKeys)) {
    const remoteSelected = snap.selectedKeys.filter((x): x is string => typeof x === 'string');
    const cur = useAppStore.getState();
    const yellow = typeof snap.yellowFilter === 'boolean' ? snap.yellowFilter : cur.yellowFilter;
    const remoteSeen = Array.isArray(snap.envKeysSeen)
      ? new Set(snap.envKeysSeen.filter((x): x is string => typeof x === 'string'))
      : null;
    // 旧版云端快照未记录 envKeysSeen 时，以快照中出现过的最大 env_<n> 下标为界，
    // 之后服务端新追加的预置源视为未见过的新源自动勾选，不覆盖旧源的取消状态
    let maxLegacyEnvIdx = -1;
    if (!remoteSeen) {
      for (const k of remoteSelected) {
        const m = /^env_(\d+)$/.exec(k);
        if (m) maxLegacyEnvIdx = Math.max(maxLegacyEnvIdx, Number(m[1]));
      }
    }
    const freshEnvKeys: string[] = [];
    for (const src of cur.envSources) {
      if (src.isAdult && yellow) continue;
      if (remoteSelected.includes(src.key)) continue;
      const seenBefore = remoteSeen
        ? remoteSeen.has(src.key)
        : (() => {
            const m = /^env_(\d+)$/.exec(src.key);
            return m ? Number(m[1]) <= maxLegacyEnvIdx : false;
          })();
      if (!seenBefore) freshEnvKeys.push(src.key);
    }
    patch.selectedKeys = [...remoteSelected, ...freshEnvKeys];
    if (remoteSeen) {
      patch.envKeysSeen = [...new Set([...remoteSeen, ...cur.envSources.map((s) => s.key)])];
    }
  }
  if (Array.isArray(snap.subscriptions)) {
    patch.subscriptions = snap.subscriptions.filter((x) => x && typeof x === 'object' && typeof x.url === 'string');
  }
  if (Array.isArray(snap.liveSubscriptions)) {
    patch.liveSubscriptions = snap.liveSubscriptions.filter((x) => x && typeof x === 'object' && typeof x.url === 'string');
  }
  if (Array.isArray(snap.liveSelectedUrls)) {
    patch.liveSelectedUrls = snap.liveSelectedUrls.filter((x): x is string => typeof x === 'string');
  }
  if (Array.isArray(snap.liveFavorites)) patch.liveFavorites = snap.liveFavorites.filter((x): x is string => typeof x === 'string');
  if (Array.isArray(snap.liveRecent)) {
    patch.liveRecent = snap.liveRecent.filter((x) => x && typeof x === 'object' && typeof x.url === 'string');
  }
  if (typeof snap.yellowFilter === 'boolean') patch.yellowFilter = snap.yellowFilter;
  if (typeof snap.adFilter === 'boolean') patch.adFilter = snap.adFilter;
  if (typeof snap.doubanEnabled === 'boolean') patch.doubanEnabled = snap.doubanEnabled;
  if (snap.recommendSource === 'douban' || snap.recommendSource === 'bangumi' || snap.recommendSource === 'hot-list') {
    patch.recommendSource = snap.recommendSource;
  }
  if (typeof snap.recommendSourceTouched === 'boolean') patch.recommendSourceTouched = snap.recommendSourceTouched;
  if (typeof snap.autoplayNext === 'boolean') patch.autoplayNext = snap.autoplayNext;
  if (snap.imageProxyMode === 'direct' || snap.imageProxyMode === 'proxy' || snap.imageProxyMode === 'custom') {
    patch.imageProxyMode = snap.imageProxyMode;
  }
  if (typeof snap.imageProxyModeTouched === 'boolean') patch.imageProxyModeTouched = snap.imageProxyModeTouched;
  if (typeof snap.customImageProxy === 'string') patch.customImageProxy = snap.customImageProxy;
  if (Object.keys(patch).length > 0) useAppStore.setState(patch);
}

/** 换账号登录时清空本机账号数据（已同步到旧账号服务端的数据不受影响） */
async function resetLocalUserData(): Promise<void> {
  await Promise.all([
    db.history.clear(),
    db.favorites.clear(),
    db.progress.clear(),
    db.searchHistory.clear(),
    db.syncTombstones.clear(),
  ]);
}

async function collectLocalChanges(): Promise<SyncChange[]> {
  const [history, favorites, progress, search, tombstones] = await Promise.all([
    db.history.toArray(),
    db.favorites.toArray(),
    db.progress.orderBy('updatedAt').reverse().limit(MAX_PROGRESS_SYNC).toArray(),
    db.searchHistory.toArray(),
    db.syncTombstones.toArray(),
  ]);
  const tombMap = new Map(tombstones.map((t) => [t.key, t]));
  const changes: SyncChange[] = [];

  const pushActive = (kind: SyncKind, itemId: string, record: unknown, updatedAt: number) => {
    const tomb = tombMap.get(`${kind}:${itemId}`);
    // 同一记录同时存在活动数据和更新的墓碑：以墓碑为准
    if (tomb && tomb.deletedAt >= updatedAt) return;
    changes.push({ kind, itemId, data: JSON.stringify(record), updatedAt: Math.max(1, Math.floor(updatedAt)), deleted: false });
  };

  for (const h of history) pushActive('history', h.id, h, h.timestamp || 0);
  for (const f of favorites) pushActive('favorite', f.id, f, f.updatedAt ?? f.addedAt ?? 0);
  for (const p of progress) pushActive('progress', p.key, p, p.updatedAt || 0);
  for (const q of search) pushActive('search', q.text, q, q.timestamp || 0);

  const settingsTs = getSettingsUpdatedAt();
  if (settingsTs > 0) pushActive('settings', SETTINGS_ITEM_ID, collectSettings(), settingsTs);

  // 游戏存档 / 战绩 & 片头片尾跳过偏好（按内容哈希检测变更时间戳）
  const meta = readLsSyncMeta();
  let metaDirty = false;
  const nowTs = Date.now();
  for (const key of SYNCED_LS_KEYS) {
    const raw = lsGet(key);
    if (!raw || raw.length > 60_000) continue;
    const h = simpleHash(raw);
    let ts = meta[key]?.ts ?? 0;
    if (!meta[key] || meta[key].hash !== h) {
      ts = nowTs;
      meta[key] = { ts, hash: h };
      metaDirty = true;
    }
    if (ts > 0) {
      changes.push({ kind: 'game', itemId: key, data: raw, updatedAt: ts, deleted: false });
    }
  }
  if (metaDirty) writeLsSyncMeta(meta);

  for (const t of tombstones) {
    changes.push({ kind: t.kind as SyncKind, itemId: t.itemId, data: '', updatedAt: Math.max(1, t.deletedAt), deleted: true });
  }
  return changes;
}

/**
 * 把服务端返回的权威快照落到本地。
 * 服务端已经合入本次提交的本地变更，因此这里可以按服务端结果对齐：
 * 删除行删本地、活动行在服务端更新时覆盖本地、本地多出来的行（服务端已裁剪/已删）清掉。
 * snapshotAt：本次提交的采样时间。同步请求在途期间新产生的本地记录（时间戳晚于它）
 * 不能因为「服务端快照里还没有」就被误删，保留下来等下一轮推送。
 */
async function applyServerRows(rows: SyncRow[], snapshotAt: number): Promise<void> {
  const rowMap = new Map<string, SyncRow>();
  for (const r of rows) rowMap.set(`${r.kind}:${r.itemId}`, r);

  // —— 历史 ——
  const serverHistoryIds = new Set<string>();
  for (const row of rows) {
    if (row.kind !== 'history') continue;
    serverHistoryIds.add(row.itemId);
    if (row.deleted) {
      await db.history.delete(row.itemId);
      continue;
    }
    const rec = parseRecord<HistoryEntry>(row.data);
    if (!rec) continue;
    const local = await db.history.get(row.itemId);
    if (!local || (local.timestamp || 0) <= row.updatedAt) {
      await db.history.put({ ...rec, id: row.itemId, timestamp: Math.max(rec.timestamp || 0, row.updatedAt) });
    }
  }
  for (const local of await db.history.toArray()) {
    if (!serverHistoryIds.has(local.id) && (local.timestamp || 0) <= snapshotAt) await db.history.delete(local.id);
  }

  // —— 收藏（含追更字段） ——
  const serverFavoriteIds = new Set<string>();
  for (const row of rows) {
    if (row.kind !== 'favorite') continue;
    serverFavoriteIds.add(row.itemId);
    if (row.deleted) {
      await db.favorites.delete(row.itemId);
      continue;
    }
    const rec = parseRecord<FavoriteEntry>(row.data);
    if (!rec) continue;
    const local = await db.favorites.get(row.itemId);
    const localTs = local ? (local.updatedAt ?? local.addedAt ?? 0) : 0;
    if (!local || localTs <= row.updatedAt) {
      await db.favorites.put({
        ...rec,
        id: row.itemId,
        addedAt: rec.addedAt || row.updatedAt,
        updatedAt: Math.max(rec.updatedAt ?? 0, row.updatedAt),
      });
    }
  }
  for (const local of await db.favorites.toArray()) {
    const localTs = local.updatedAt ?? local.addedAt ?? 0;
    if (!serverFavoriteIds.has(local.id) && localTs <= snapshotAt) await db.favorites.delete(local.id);
  }

  // —— 续播进度 ——
  const serverProgressKeys = new Set<string>();
  for (const row of rows) {
    if (row.kind !== 'progress') continue;
    serverProgressKeys.add(row.itemId);
    if (row.deleted) {
      await db.progress.delete(row.itemId);
      continue;
    }
    const rec = parseRecord<ProgressEntry>(row.data);
    if (!rec) continue;
    const local = await db.progress.get(row.itemId);
    if (!local || (local.updatedAt || 0) <= row.updatedAt) {
      await db.progress.put({ ...rec, key: row.itemId, updatedAt: Math.max(rec.updatedAt || 0, row.updatedAt) });
    }
  }
  for (const local of await db.progress.toArray()) {
    if (!serverProgressKeys.has(local.key) && (local.updatedAt || 0) <= snapshotAt) await db.progress.delete(local.key);
  }

  // —— 最近搜索 ——
  const serverSearchTexts = new Set<string>();
  for (const row of rows) {
    if (row.kind !== 'search') continue;
    serverSearchTexts.add(row.itemId);
    if (row.deleted) {
      await db.searchHistory.delete(row.itemId);
      continue;
    }
    const rec = parseRecord<SearchHistoryEntry>(row.data);
    const local = await db.searchHistory.get(row.itemId);
    if (!local || (local.timestamp || 0) <= row.updatedAt) {
      await db.searchHistory.put({ text: row.itemId, timestamp: Math.max(rec?.timestamp || 0, row.updatedAt) });
    }
  }
  for (const local of await db.searchHistory.toArray()) {
    if (!serverSearchTexts.has(local.text) && (local.timestamp || 0) <= snapshotAt) await db.searchHistory.delete(local.text);
  }

  // —— 设置 / 片源配置（整份快照 LWW） ——
  const settingsRow = rowMap.get(`settings:${SETTINGS_ITEM_ID}`);
  if (settingsRow && !settingsRow.deleted) {
    const localTs = getSettingsUpdatedAt();
    if (settingsRow.updatedAt > localTs) {
      const snap = parseRecord<Partial<SettingsSnapshot>>(settingsRow.data);
      if (snap) applySettingsSnapshot(snap);
      lsSet(SYNC_SETTINGS_TS_KEY, String(settingsRow.updatedAt));
    }
  }

  // —— 游戏存档 / 战绩 & 剧集片头片尾跳过偏好（每键独立 LWW） ——
  const gameMeta = readLsSyncMeta();
  let gameMetaDirty = false;
  for (const key of SYNCED_LS_KEYS) {
    const row = rowMap.get(`game:${key}`);
    if (!row || row.deleted || !row.data) continue;
    const localTs = gameMeta[key]?.ts ?? 0;
    if (row.updatedAt > localTs) {
      lsSet(key, row.data);
      gameMeta[key] = { ts: row.updatedAt, hash: simpleHash(row.data) };
      gameMetaDirty = true;
    }
  }
  if (gameMetaDirty) writeLsSyncMeta(gameMeta);

  // —— 墓碑清理：服务端已确认（同时间或更新）或超过保留期的可以删掉 ——
  const now = Date.now();
  for (const t of await db.syncTombstones.toArray()) {
    const row = rowMap.get(t.key);
    const confirmed = row ? row.updatedAt >= t.deletedAt : false;
    const expired = t.deletedAt < now - SYNC_TOMBSTONE_TTL_MS;
    if (confirmed || expired) await db.syncTombstones.delete(t.key);
  }
}

/**
 * 立即同步一次：提交本地全量快照 → 服务端 LWW 合并 → 回写权威结果。
 * 返回是否成功；失败原因写入 useSyncStore.error（不抛出，避免调用方未捕获）。
 */
export async function syncNow(): Promise<boolean> {
  if (!identity) return false;
  if (syncing) {
    pendingPush = true;
    return false;
  }
  const userId = identity.userId;
  syncing = true;
  pendingPush = false;
  useSyncStore.getState().patch({ state: 'syncing', error: null });
  try {
    // 换账号：先清空本机账号数据，避免上一位用户的收藏/历史混入当前账号
    const lastUser = lsGet(SYNC_USER_KEY);
    if (lastUser && lastUser !== userId) {
      await resetLocalUserData();
    }
    if (identity?.userId !== userId) return false;
    lsSet(SYNC_USER_KEY, userId);

    // 采样时间在读取本地快照之前：之后新写入的记录不会被本次服务端快照误删
    const snapshotAt = Date.now();
    const [localChanges, bookmarks, watchlist] = await Promise.all([
      collectLocalChanges(), collectBookmarkSnapshot(userId), collectWatchlistSnapshot(userId),
    ]);
    if (identity?.userId !== userId) return false;
    const changes = [...bookmarks.changes, ...watchlist.changes, ...localChanges];
    const res = await api.syncPush(changes, userId);
    if (identity?.userId !== userId) return false;
    if (!res?.success || !Array.isArray(res.rows)) throw new Error(res?.error || '同步失败');
    // 提交了数据却收到空结果，说明服务端异常：宁可报错也不能按空结果清空本地
    if (!res.watchlistSync && watchlist.changes.length > 0) throw new Error('服务端暂不支持待看清单同步');
    if (res.rows.length === 0 && (localChanges.some((change) => !change.deleted)
      || (!res.bookmarkSync && bookmarks.changes.length > 0))) throw new Error('服务端未返回同步结果');

    applyingRemote = true;
    try {
      if (res.bookmarkSync) {
        await applyBookmarkRows(userId, res.rows, bookmarks);
        if (bookmarks.changes.length === BOOKMARK_SYNC_BATCH) pendingPush = true;
      }
      if (identity?.userId !== userId) return false;
      if (res.watchlistSync) {
        await applyWatchlistRows(userId, res.rows, watchlist);
        if (watchlist.changes.length === WATCHLIST_SYNC_BATCH) pendingPush = true;
      }
      if (identity?.userId !== userId) return false;
      await applyServerRows(res.rows, snapshotAt);
    } finally {
      applyingRemote = false;
    }

    const now = Date.now();
    lsSet(SYNC_LAST_AT_KEY, String(now));
    useSyncStore.getState().patch({ state: 'synced', lastSyncAt: now, error: null });
    return true;
  } catch (err) {
    if (identity?.userId !== userId) return false;
    recordDiagnostic('sync-error', { feature: 'sync', reason: diagnosticReason(err) });
    const message = err instanceof Error ? err.message : '同步失败';
    useSyncStore.getState().patch({ state: 'error', error: message });
    return false;
  } finally {
    syncing = false;
    if (pendingPush) {
      pendingPush = false;
      schedulePush(300);
    }
  }
}

function schedulePush(delay: number): void {
  if (!identity) return;
  // 已有排期时不重置计时：播放进度这类持续变化也能按时同步，而不是无限延后
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void syncNow();
  }, delay);
}

/** 本地数据变更后调用：防抖推送（无登录身份时静默忽略） */
export function requestSync(): void {
  schedulePush(PUSH_DEBOUNCE_MS);
}

/** 回到前台时拉取：最小间隔 30s，避免频繁切标签页反复请求 */
export async function pullIfStale(): Promise<void> {
  if (!identity || syncing) return;
  const last = Number(lsGet(SYNC_LAST_AT_KEY) || '0');
  if (Date.now() - last < PULL_MIN_INTERVAL_MS) return;
  await syncNow();
}

/**
 * 由 CloudSyncBridge 在登录状态变化时调用。
 * 访客（共享身份，无独立账号行）不参与同步。
 */
export function setSyncIdentity(next: { userId: string; role: string } | null): void {
  if (!next || next.role === 'guest') {
    identity = null;
    useSyncStore.getState().patch({ enabled: false, state: 'idle', error: null });
    return;
  }
  if (identity && identity.userId === next.userId) return;
  identity = next;
  const last = Number(lsGet(SYNC_LAST_AT_KEY) || '0');
  useSyncStore.getState().patch({ enabled: true, lastSyncAt: last || null, state: 'idle', error: null });
}

/** 当前是否有登录身份参与同步 */
export function hasSyncIdentity(): boolean {
  return identity !== null;
}

/** 启动全局监听：本地数据变更、设置变更、回到前台。只执行一次。 */
export function startCloudSyncWatchers(): void {
  if (watchersStarted || typeof window === 'undefined') return;
  watchersStarted = true;

  window.addEventListener(LOCAL_DATA_CHANGED_EVENT, () => {
    if (applyingRemote) return;
    requestSync();
  });
  window.addEventListener(BOOKMARK_CHANGED_EVENT, () => requestSync());
  // 待看清单只在本地操作时发出事件，远端写入期间也需要安排后续同步。
  window.addEventListener(WATCHLIST_CHANGED_EVENT, () => requestSync());

  window.addEventListener(WATCH_SKIP_CHANGED_EVENT, () => {
    if (applyingRemote) return;
    requestSync();
  });

  window.addEventListener(USER_MEMORY_CHANGED_EVENT, () => {
    if (applyingRemote) return;
    requestSync();
  });

  // 设置变更监听：等持久化状态恢复完成后再接管，避免启动 rehydrate 被误判为「用户改了设置」
  const beginSettingsWatch = () => {
    let prev = useAppStore.getState();
    useAppStore.subscribe((state) => {
      if (applyingRemote || suppressSettingsDepth > 0) {
        prev = state;
        return;
      }
      let changed = false;
      for (const key of SYNCED_SETTING_KEYS) {
        if (state[key] !== prev[key]) {
          changed = true;
          break;
        }
      }
      prev = state;
      if (!changed) return;
      lsSet(SYNC_SETTINGS_TS_KEY, String(Date.now()));
      requestSync();
    });
  };
  if (useAppStore.persist.hasHydrated()) beginSettingsWatch();
  else useAppStore.persist.onFinishHydration(beginSettingsWatch);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void pullIfStale();
  });
  window.addEventListener('online', () => requestSync());
}

/** 供调试 / 测试：重置模块内状态（生产代码不调用） */
export function __resetCloudSyncForTests(): void {
  identity = null;
  syncing = false;
  pendingPush = false;
  applyingRemote = false;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = null;
}
