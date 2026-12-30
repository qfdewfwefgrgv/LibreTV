import Dexie, { type EntityTable } from 'dexie';
import type { WatchlistItem } from './watchlist';
import type { SourceConfig } from './types';
// 仅类型引入：store.ts 运行时会引用本模块，反向只取类型不会形成运行时循环
import type { LiveProbeEntry } from './store';
import { PERSIST_KEY, flushPendingPersist } from './persist-storage';
import { makeBookmarkItem, parseLegacyBookmarkKey, type WatchBookmarkGroup, type WatchBookmarkItem } from './watch-bookmarks';

/**
 * IndexedDB 持久化（替代旧版 localStorage 数据库）：
 * - 观看历史不再冗余存储全集 URL 列表（旧版长剧 × 50 条极易撑爆 5MB 配额），
 *   只存定位信息（sourceKey+vodId+index），进入播放页时按需重新拉详情，
 *   顺带免费获得「剧集更新同步」能力。
 * - v2：直播测活缓存从 localStorage（随 zustand persist 整体重写）迁入独立表，
 *   高频写入不再拖累设置快照的序列化。
 */

export interface HistoryEntry {
  /** 主键：`${sourceKey}_${vodId}` */
  id: string;
  sourceKey: string;
  sourceUrl?: string;
  vodId: string;
  title: string;
  pic?: string;
  episodeIndex: number;
  totalEpisodes: number;
  playbackPosition: number;
  duration: number;
  timestamp: number;
}

export interface ProgressEntry {
  key: string; // `${sourceKey}_${vodId}_${episodeIndex}`
  position: number;
  duration: number;
  updatedAt: number;
}

export interface SearchHistoryEntry {
  text: string;
  timestamp: number;
}

export interface SegmentMetaEntry {
  /** Cache Storage 中的 key（归一化的分片绝对地址，或同源代理地址） */
  key: string;
  /** 所属剧集：`${source}:${vodId}:${episodeIndex}`，用于按集淘汰 */
  episodeKey: string;
  /** 片段序号（1 基，便于排查） */
  index: number;
  bytes: number;
  /** 预取时记录的真实耗时（毫秒），loader 命中缓存时合成进 hls.js stats 防 ABR 误判 */
  costMs: number;
  lastAccess: number;
}

export type DownloadStatus = 'waiting' | 'downloading' | 'paused' | 'completed' | 'error';

export interface DownloadEpisode {
  id: string;
  title: string;
  index: number;
}

export interface DownloadVariant {
  height: number;
  bandwidth: number;
}

export interface DownloadTaskEntry {
  id: string;
  ownerId?: string;
  destination?: 'app' | 'browser';
  runId?: string;
  leaseUntil?: number;
  /** 播放页 m3u8 地址（直连或代理形式，入队时的原样） */
  url: string;
  title: string;
  episode?: DownloadEpisode;
  variant?: DownloadVariant;
  /** 批量任务的清晰度偏好，0 表示自动选档。 */
  preferredHeight?: number;
  estimatedBytes?: number;
  /** 输出格式 */
  format: 'TS' | 'MP4';
  status: DownloadStatus;
  finished: number;
  total: number;
  errorNum: number;
  /**
   * 直链影片（非 HLS）在手机浏览器上被交给系统下载器接管：
   * 此刻文件可能还一个字都没落盘，所以不能显示「已完成」——
   * 那会让用户以为本机已存好，实际进度只在系统下载通知里。
   */
  handedOff?: boolean;
  /** 最近一次失败的原因（中文，取自 friendlyError）：面板直接展示，不再只丢一句「下载中断」 */
  errorMsg?: string;
  createdAt: number;
  updatedAt: number;
}

export interface DownloadedFileEntry {
  /** 主键：`dl_<时间戳>_<随机串>` */
  id: string;
  ownerId?: string;
  title: string;
  episode?: DownloadEpisode;
  /** 文件名（含扩展名） */
  filename: string;
  mime: string;
  bytes: number;
  createdAt: number;
  /** 视频内容本体（IndexedDB 原生支持 Blob 存储）。
   * 分片写入（chunked=true）时这里是空 Blob，本体在 downloadChunks 表里。 */
  blob: Blob;
  /** 大文件分片存储：字节在 downloadChunks 中逐片落盘，不整包进内存 */
  chunked?: boolean;
  /** chunked 时的分片总数，用于完整性校验 */
  chunkCount?: number;
}

/** 大文件边下边写的分片记录：每片独立成行，避免 2GB 整包 Blob 撑爆内存 */
export interface DownloadChunkEntry {
  /** `${fileId}:${index}` */
  key: string;
  fileId: string;
  /** 从 0 开始的顺序号 */
  index: number;
  blob: Blob;
  bytes: number;
}

/** 不含 blob 的片库条目：列表页只读元信息，播放时才按 id 取本体 */
export type DownloadedFileMeta = Omit<DownloadedFileEntry, 'blob'>;

/**
 * 视频收藏：与观看历史同构（只存定位信息，不冗余存剧集列表），
 * 这样源站更新剧集后收藏项仍是最新的；`addedAt` 独立于历史的时间戳，
 * 避免「看过一次就把收藏顶到最前」这种互相干扰的排序。
 */
export interface FavoriteEntry {
  /** 主键：`${sourceKey}_${vodId}` */
  id: string;
  sourceKey: string;
  sourceUrl?: string;
  vodId: string;
  title: string;
  pic?: string;
  /** 上次打开的集数（0 基），用于「从第 N 集继续」 */
  episodeIndex: number;
  totalEpisodes: number;
  addedAt: number;
  /** 最近一次确认到的源站总集数（追更对比基准） */
  latestEpisodes?: number;
  /** 最近一次拿到的源站备注（如「更新至 12 集」「全 34 集」） */
  latestRemarks?: string;
  /** 是否有新集未看 */
  hasUpdate?: boolean;
  /** 本轮更新中尚未打开的第一集（0 基）。 */
  firstNewEpisodeIndex?: number;
  /** 最近一次发现更新的时间 */
  updateDetectedAt?: number;
  /** 最近一次检查更新的时间 */
  lastCheckedAt?: number;
  /** 记录最后修改时间（云同步 LWW 用；缺省回退 addedAt） */
  updatedAt?: number;
}

/** 云同步删除墓碑：本地删除后留一条记录，防止其他设备把旧数据同步回来 */
export interface SyncTombstoneEntry {
  /** `${kind}:${itemId}` */
  key: string;
  kind: string;
  itemId: string;
  deletedAt: number;
}

export const db = new Dexie('libretv') as Dexie & {
  history: EntityTable<HistoryEntry, 'id'>;
  progress: EntityTable<ProgressEntry, 'key'>;
  searchHistory: EntityTable<SearchHistoryEntry, 'text'>;
  liveProbe: EntityTable<LiveProbeEntry & { url: string }, 'url'>;
  segmentMeta: EntityTable<SegmentMetaEntry, 'key'>;
  downloads: EntityTable<DownloadTaskEntry, 'id'>;
  downloadedFiles: EntityTable<DownloadedFileEntry, 'id'>;
  downloadChunks: EntityTable<DownloadChunkEntry, 'key'>;
  favorites: EntityTable<FavoriteEntry, 'id'>;
  syncTombstones: EntityTable<SyncTombstoneEntry, 'key'>;
  watchBookmarkItems: EntityTable<WatchBookmarkItem, 'key'>;
  watchlistItems: EntityTable<WatchlistItem, 'key'>;
};

db.version(1).stores({
  history: 'id, timestamp',
  progress: 'key, updatedAt',
  searchHistory: 'text, timestamp',
});

// v2 仅新增表；Dexie 会自动继承低版本的表结构
db.version(2).stores({
  liveProbe: 'url',
});

// v3：视频片段缓存元数据（Cache Storage 存字节、这里存 LRU 索引）与离线下载任务
db.version(3).stores({
  segmentMeta: 'key, episodeKey, lastAccess',
  downloads: 'id, createdAt',
});

// v4：应用内「已下载文件」——App WebView 无法触发浏览器下载，
// 下载完成的视频整包 Blob 落 IndexedDB，「我的 → 已下载文件」里播放/导出/删除
db.version(4).stores({
  downloadedFiles: 'id, createdAt',
});

// v5：视频收藏。此前只有直播频道收藏（liveFavorites，存 zustand persist），
// 点播影片没有收藏位——「我的片库」需要它，且必须按 addedAt 排序
// 而不是复用 history.timestamp，否则看一次就把收藏顶到最前。
db.version(5).stores({
  favorites: 'id, addedAt',
});

// v6：大文件分片存储表。按 fileId 查询、按 index 排序即可拼回整片，
// 单条记录只是一次 write 的数据量（通常几 MB），不会把整部电影塞进内存。
db.version(6).stores({
  downloadChunks: 'key, fileId, [fileId+index]',
});

// v7：云同步删除墓碑。本地删除历史/收藏/搜索记录时留一条墓碑，
// 下次同步把它推给服务端，避免另一台设备把已删数据又同步回来。
db.version(7).stores({
  syncTombstones: 'key, kind, deletedAt',
});
db.version(8).stores({
  downloadedFiles: 'id, createdAt, ownerId',
});
db.version(9).stores({
  watchBookmarks: 'key',
});
db.version(10).stores({
  watchBookmarkItems: 'key, ownerId, episodeKey',
}).upgrade(async (tx) => {
  const legacy = tx.table<WatchBookmarkGroup>('watchBookmarks');
  for (const group of await legacy.toArray()) {
    const target = parseLegacyBookmarkKey(group.key);
    if (!target || !Array.isArray(group.bookmarks)) continue;
    // 旧版无写入时间，迁移记录优先级低于云端已存在的书签和删除记录。
    await tx.table<WatchBookmarkItem>('watchBookmarkItems').bulkPut(
      group.bookmarks.map((bookmark) => makeBookmarkItem(target.ownerId, target, bookmark, '', 1, true)),
    );
  }
  await legacy.clear();
});
db.version(11).stores({
  watchlistItems: 'key, ownerId',
});

/** 本地账号数据变更事件：cloud-sync 监听后防抖推送（db.ts 不反向依赖云同步模块） */
export const LOCAL_DATA_CHANGED_EVENT = 'libretv:local-data-changed';

function notifyLocalDataChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LOCAL_DATA_CHANGED_EVENT));
}

async function recordTombstone(kind: string, itemId: string): Promise<void> {
  await db.syncTombstones.put({ key: `${kind}:${itemId}`, kind, itemId, deletedAt: Date.now() });
}

async function recordTombstones(entries: { kind: string; itemId: string }[]): Promise<void> {
  if (entries.length === 0) return;
  const now = Date.now();
  await db.syncTombstones.bulkPut(
    entries.map((e) => ({ key: `${e.kind}:${e.itemId}`, kind: e.kind, itemId: e.itemId, deletedAt: now }))
  );
}

export const MAX_HISTORY = 100;
export const MAX_SEARCH_HISTORY = 10;

export async function upsertHistory(entry: Omit<HistoryEntry, 'id'>): Promise<void> {
  const id = `${entry.sourceKey}_${entry.vodId}`;
  await db.transaction('rw', db.history, async () => {
    const existing = await db.history.get(id);
    const sameEpisode = existing?.episodeIndex === entry.episodeIndex ? existing : undefined;
    const hasProgress = entry.duration > 0 || entry.playbackPosition > 10;
    await db.history.put({
      ...existing,
      ...entry,
      id,
      playbackPosition: hasProgress ? entry.playbackPosition : (sameEpisode?.playbackPosition ?? entry.playbackPosition),
      duration: entry.duration || sameEpisode?.duration || 0,
      timestamp: Date.now(),
    });
    const count = await db.history.count();
    if (count > MAX_HISTORY) {
      const oldest = await db.history.orderBy('timestamp').limit(count - MAX_HISTORY).primaryKeys();
      await db.history.bulkDelete(oldest);
    }
  });
  notifyLocalDataChanged();
}

export async function updateHistoryProgress(
  sourceKey: string,
  vodId: string,
  episodeIndex: number,
  position: number,
  duration: number
): Promise<void> {
  const id = `${sourceKey}_${vodId}`;
  const updated = await db.transaction('rw', db.history, async () => {
    const existing = await db.history.get(id);
    if (!existing || existing.episodeIndex !== episodeIndex) return false;
    if (Math.abs(existing.playbackPosition - position) < 2 && Math.abs(existing.duration - duration) < 2) return false;
    await db.history.update(id, {
      playbackPosition: position,
      duration,
      timestamp: Date.now(),
    });
    return true;
  });
  if (updated) notifyLocalDataChanged();
}

export async function removeHistory(sourceKey: string, vodId: string): Promise<void> {
  const id = `${sourceKey}_${vodId}`;
  // 一并清掉该片的续播进度，否则重新打开时还会从旧进度续播
  const progressKeys = (await db.progress.where('key').startsWith(`${sourceKey}_${vodId}_`).primaryKeys()) as string[];
  await Promise.all([
    db.history.delete(id),
    ...progressKeys.map((key) => db.progress.delete(key)),
    recordTombstones([
      { kind: 'history', itemId: id },
      ...progressKeys.map((key) => ({ kind: 'progress', itemId: key })),
    ]),
  ]);
  notifyLocalDataChanged();
}

export async function clearAllHistory(): Promise<void> {
  // 一并清进度表：否则从历史重新打开时可能取到已清空的旧进度
  const [historyKeys, progressKeys] = await Promise.all([
    db.history.toCollection().primaryKeys(),
    db.progress.toCollection().primaryKeys(),
  ]);
  await Promise.all([
    db.history.clear(),
    db.progress.clear(),
    recordTombstones([
      ...(historyKeys as string[]).map((id) => ({ kind: 'history', itemId: id })),
      ...(progressKeys as string[]).map((key) => ({ kind: 'progress', itemId: key })),
    ]),
  ]);
  notifyLocalDataChanged();
}

export function progressKeyOf(sourceKey: string, vodId: string, episodeIndex: number): string {
  return `${sourceKey}_${vodId}_${episodeIndex}`;
}

export async function saveProgress(sourceKey: string, vodId: string, episodeIndex: number, position: number, duration: number): Promise<void> {
  if (!duration || position < 1) return;
  await db.progress.put({
    key: progressKeyOf(sourceKey, vodId, episodeIndex),
    position,
    duration,
    updatedAt: Date.now(),
  });
  notifyLocalDataChanged();
}

export async function clearProgress(sourceKey: string, vodId: string, episodeIndex: number): Promise<void> {
  const key = progressKeyOf(sourceKey, vodId, episodeIndex);
  await Promise.all([db.progress.delete(key), recordTombstone('progress', key)]);
  notifyLocalDataChanged();
}

export async function addSearchHistory(text: string): Promise<void> {
  const t = text.trim().slice(0, 50);
  if (!t) return;
  await db.searchHistory.put({ text: t, timestamp: Date.now() });
  const count = await db.searchHistory.count();
  if (count > MAX_SEARCH_HISTORY) {
    const oldest = await db.searchHistory.orderBy('timestamp').limit(count - MAX_SEARCH_HISTORY).toArray();
    await db.searchHistory.bulkDelete(oldest.map((o) => o.text));
  }
  notifyLocalDataChanged();
}

export async function removeSearchHistory(text: string): Promise<void> {
  await Promise.all([db.searchHistory.delete(text), recordTombstone('search', text)]);
  notifyLocalDataChanged();
}

export async function clearSearchHistory(): Promise<void> {
  const keys = (await db.searchHistory.toCollection().primaryKeys()) as string[];
  await Promise.all([
    db.searchHistory.clear(),
    recordTombstones(keys.map((text) => ({ kind: 'search', itemId: text }))),
  ]);
  notifyLocalDataChanged();
}

/** 撤销「清空搜索记录」：按原时间戳回填，保持原有顺序 */
export async function restoreSearchHistory(entries: SearchHistoryEntry[]): Promise<void> {
  if (entries.length === 0) return;
  await db.searchHistory.bulkPut(entries);
  notifyLocalDataChanged();
}

// —— 直播测活缓存（TTL 过滤由调用方负责，本层只管存取） ——

export async function loadLiveProbeResults(): Promise<Record<string, LiveProbeEntry>> {
  const rows = await db.liveProbe.toArray();
  const out: Record<string, LiveProbeEntry> = {};
  for (const r of rows) out[r.url] = r;
  return out;
}

export async function saveLiveProbeResults(entries: Record<string, LiveProbeEntry>): Promise<void> {
  const rows = Object.entries(entries).map(([url, e]) => ({ ...e, url }));
  if (rows.length > 0) await db.liveProbe.bulkPut(rows);
}

export async function clearLiveProbeResultsDb(): Promise<void> {
  await db.liveProbe.clear();
}

// —— 应用内「已下载文件」 ——

/** 列表刷新事件：写入/删除后派发，「已下载文件」面板据此实时刷新 */
export const DOWNLOADED_FILES_CHANGED_EVENT = 'libretv:downloaded-files-changed';

function notifyDownloadedFilesChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DOWNLOADED_FILES_CHANGED_EVENT));
  }
}

export async function saveDownloadedFile(entry: DownloadedFileEntry): Promise<void> {
  await db.downloadedFiles.put(entry);
  notifyDownloadedFilesChanged();
}

export async function completeAppDownload(
  taskId: string,
  runId: string,
  entry: DownloadedFileEntry & { ownerId: string },
  signal?: AbortSignal,
): Promise<void> {
  await db.transaction('rw', db.downloads, db.downloadedFiles, async () => {
    const task = await db.downloads.get(taskId);
    if (signal?.aborted || task?.runId !== runId || task.destination !== 'app' ||
        task.ownerId !== entry.ownerId || entry.id !== runId) {
      throw new DOMException('下载已经中断', 'AbortError');
    }
    await db.downloadedFiles.put(entry);
    await db.downloads.update(taskId, {
      status: 'completed', finished: task.total || task.finished, runId: undefined, leaseUntil: undefined, updatedAt: Date.now(),
    });
    if (signal?.aborted) throw new DOMException('下载已经中断', 'AbortError');
  });
  notifyDownloadedFilesChanged();
}

/** 列出已下载文件（含 blob，新→旧排序） */
export async function listDownloadedFiles(ownerId?: string): Promise<DownloadedFileEntry[]> {
  if (!ownerId) return [];
  const rows = await db.downloadedFiles.where('ownerId').equals(ownerId).toArray();
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function removeDownloadedFile(id: string, ownerId?: string): Promise<void> {
  if (!ownerId || (await db.downloadedFiles.get(id))?.ownerId !== ownerId) return;
  await db.transaction('rw', db.downloadedFiles, db.downloadChunks, async () => {
    await db.downloadedFiles.delete(id);
    await deleteDownloadedChunks(id);
  });
  notifyDownloadedFilesChanged();
}

export async function clearDownloadedFiles(ownerId?: string): Promise<void> {
  if (!ownerId) return;
  const ids = await db.downloadedFiles.where('ownerId').equals(ownerId).primaryKeys();
  for (const id of ids) await removeDownloadedFile(id, ownerId);
}

/**
 * 片库列表用的元信息（**不含 blob**）。
 * 直接 listDownloadedFiles() 会把每个视频的整包字节都拉进内存——
 * 存了 5 部 2GB 影片就是 10GB，列表页必崩。这里用游标只挑元字段，
 * 播放时再按 id 单独取本体。
 */
export async function listDownloadedFilesMeta(ownerId: string): Promise<DownloadedFileMeta[]> {
  const out: DownloadedFileMeta[] = [];
  await db.downloadedFiles
    .where('ownerId')
    .equals(ownerId)
    .each((row) => {
      out.push({
        id: row.id,
        title: row.title,
        episode: row.episode,
        filename: row.filename,
        mime: row.mime,
        bytes: row.bytes,
        createdAt: row.createdAt,
      });
    });
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * 逐片写入大文件。每片独立事务，写一片落一片——页面刷新/崩溃时最多丢最后一片，
 * 不会像整包 Blob 那样把几 GB 堆在 JS 内存里导致标签页被杀。
 * 调用方在 close 时再写元信息（chunked=true / chunkCount）。
 */
export async function saveDownloadedChunk(
  fileId: string,
  index: number,
  blob: Blob
): Promise<void> {
  await db.downloadChunks.put({
    key: `${fileId}:${String(index).padStart(8, '0')}`,
    fileId,
    index,
    blob,
    bytes: blob.size,
  });
}

/** 大文件写完后清理残留分片（中止/失败时调用），避免半截文件留在磁盘上 */
export async function deleteDownloadedChunks(fileId: string): Promise<void> {
  await db.downloadChunks.where('fileId').equals(fileId).delete();
}

/** 已写入的分片数：用于断点续传与完整性校验 */
export async function countDownloadedChunks(fileId: string): Promise<number> {
  return db.downloadChunks.where('fileId').equals(fileId).count();
}

/** 按 id 取单个视频本体（供播放 / 导出，用完记得 revokeObjectURL）。
 * chunked 文件按 index 顺序把分片拼回一个 Blob —— 拼接只建立引用，不复制字节。 */
export async function getDownloadedFileBlob(id: string, ownerId: string): Promise<Blob | null> {
  const row = await db.downloadedFiles.get(id);
  if (!ownerId || !row || row.ownerId !== ownerId) return null;
  if (!row.chunked) return row.blob.size === row.bytes && row.bytes > 0 ? row.blob : null;
  const chunks = await db.downloadChunks.where('fileId').equals(id).sortBy('index');
  if (chunks.length === 0) return null;
  // 缺失分片会导致视频损坏：宁可明确报「文件不完整」，也不要拼出个能播一半的坏片
  if (row.chunkCount && chunks.length < row.chunkCount) return null;
  // 只取元信息记录的数量，忽略异常残留的多余分片
  const parts = row.chunkCount ? chunks.slice(0, row.chunkCount) : chunks;
  if (parts.some((part, index) => part.index !== index)) return null;
  const blob = new Blob(parts.map((c) => c.blob), { type: row.mime });
  return blob.size === row.bytes && row.bytes > 0 ? blob : null;
}

/** 片库已占用字节数（游标累加元字段，不触碰 blob） */
export async function downloadedBytesTotal(): Promise<number> {
  let sum = 0;
  await db.downloadedFiles.each((row) => {
    sum += row.bytes || 0;
  });
  return sum;
}

/**
 * 入库前的容量预判：浏览器配额（通常是磁盘可用空间的百分比）不足以再放
 * bytes 字节时返回 false，调用方据此降级为「只交给系统下载」而不是写库失败。
 * 拿不到 estimate（Safari 部分版本）时放行，交给 put 本身的 QuotaExceededError 兜底。
 */
export interface StorageRoom {
  quota: number;
  usage: number;
  available: number;
}

/** 可用存储空间（字节）。浏览器不给 estimate 时返回 null，调用方据此隐藏提示。 */
export async function getStorageRoom(): Promise<StorageRoom | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  try {
    const est = await navigator.storage.estimate();
    if (typeof est.quota !== 'number' || typeof est.usage !== 'number') return null;
    return { quota: est.quota, usage: est.usage, available: Math.max(0, est.quota - est.usage) };
  } catch {
    return null;
  }
}

export async function hasRoomForBytes(bytes: number): Promise<boolean> {
  const room = await getStorageRoom();
  if (!room) return true;
  return room.available > bytes * 1.15;
}

// —— 视频收藏 ——

export const MAX_FAVORITES = 500;

function favoriteId(sourceKey: string, vodId: string): string {
  return `${sourceKey}_${vodId}`;
}

/** 收藏一条影片（幂等：重复收藏只刷新元信息与 addedAt） */
export async function addFavorite(entry: Omit<FavoriteEntry, 'id' | 'addedAt'>): Promise<void> {
  const now = Date.now();
  await db.favorites.put({
    ...entry,
    id: favoriteId(entry.sourceKey, entry.vodId),
    addedAt: now,
    // 收藏当下就拿得到集数，视为已完成一次更新检查
    latestEpisodes: entry.latestEpisodes ?? entry.totalEpisodes,
    hasUpdate: false,
    firstNewEpisodeIndex: undefined,
    updateDetectedAt: undefined,
    lastCheckedAt: now,
    updatedAt: now,
  });
  const count = await db.favorites.count();
  if (count > MAX_FAVORITES) {
    const oldest = await db.favorites.orderBy('addedAt').limit(count - MAX_FAVORITES).toArray();
    await db.favorites.bulkDelete(oldest.map((o) => o.id));
  }
  notifyLocalDataChanged();
}

export async function removeFavorite(sourceKey: string, vodId: string): Promise<void> {
  const id = favoriteId(sourceKey, vodId);
  await Promise.all([db.favorites.delete(id), recordTombstone('favorite', id)]);
  notifyLocalDataChanged();
}

export async function isFavorited(sourceKey: string, vodId: string): Promise<boolean> {
  return (await db.favorites.get(favoriteId(sourceKey, vodId))) !== undefined;
}

/** 一次追更检查的结果（供 UI 汇总提示） */
export interface FavoriteUpdateInfo {
  id: string;
  title: string;
  sourceKey: string;
  vodId: string;
  previousEpisodes: number;
  latestEpisodes: number;
  /** 本次检查是否发现集数增长 */
  grew: boolean;
  /** 检查后是否处于「有更新」状态 */
  hasUpdate: boolean;
}

/**
 * 写入一次追更检查结果（集数 + 源站备注）。
 * - episodes 比已知集数多 → 标记 hasUpdate 并刷新 totalEpisodes；
 * - 传入 watchingIndex 且用户正看到最新一集 → 视为已追平，清除标记；
 * - lastCheckedAt 用于节流，避免频繁打源站。
 */
export async function applyFavoriteCheck(
  sourceKey: string,
  vodId: string,
  episodes: number,
  remarks?: string,
  watchingIndex?: number,
  expectedAddedAt?: number,
): Promise<FavoriteUpdateInfo | null> {
  const id = favoriteId(sourceKey, vodId);
  if (!Number.isSafeInteger(episodes) || episodes <= 0) return null;
  const info = await db.transaction('rw', db.favorites, async () => {
    const fav = await db.favorites.get(id);
    if (!fav || (expectedAddedAt !== undefined && fav.addedAt !== expectedAddedAt)) return null;
    const now = Date.now();
    const prevKnown = Math.max(fav.latestEpisodes ?? 0, fav.totalEpisodes ?? 0, 0);
    const latestEpisodes = Math.max(episodes, prevKnown);
    const grew = prevKnown > 0 && episodes > prevKnown;
    const watched = watchingIndex !== undefined && Number.isSafeInteger(watchingIndex)
      && watchingIndex >= 0 && watchingIndex < episodes ? watchingIndex : undefined;
    const caughtUp = watched === latestEpisodes - 1;
    const hasUpdate = !caughtUp && (Boolean(fav.hasUpdate) || grew);

    let firstNewEpisodeIndex: number | undefined;
    if (hasUpdate) {
      firstNewEpisodeIndex = fav.hasUpdate ? (fav.firstNewEpisodeIndex ?? Math.max(0, prevKnown - 1)) : prevKnown;
      if (watched === firstNewEpisodeIndex) firstNewEpisodeIndex += 1;
    }
    await db.favorites.update(id, {
      episodeIndex: watched ?? fav.episodeIndex,
      totalEpisodes: latestEpisodes,
      latestEpisodes,
      latestRemarks: episodes >= prevKnown && remarks ? remarks : fav.latestRemarks,
      lastCheckedAt: now,
      updatedAt: Math.max(now, (fav.updatedAt ?? fav.addedAt) + 1),
      hasUpdate,
      firstNewEpisodeIndex,
      updateDetectedAt: hasUpdate ? (fav.updateDetectedAt ?? now) : undefined,
    });
    return { id, title: fav.title, sourceKey, vodId, previousEpisodes: prevKnown, latestEpisodes, grew, hasUpdate };
  });
  if (info) notifyLocalDataChanged();
  return info;
}

/** 用户手动清除更新提醒，观看进度保留。 */
export async function dismissFavoriteUpdate(sourceKey: string, vodId: string): Promise<void> {
  const id = favoriteId(sourceKey, vodId);
  const changed = await db.transaction('rw', db.favorites, async () => {
    const fav = await db.favorites.get(id);
    if (!fav?.hasUpdate) return false;
    await db.favorites.update(id, {
      hasUpdate: false, firstNewEpisodeIndex: undefined, updateDetectedAt: undefined,
      updatedAt: Math.max(Date.now(), (fav.updatedAt ?? fav.addedAt) + 1),
    });
    return true;
  });
  if (changed) notifyLocalDataChanged();
}

/** 检查失败时只刷新 lastCheckedAt，避免源站临时不可达时每次进入页面都重试 */
export async function markFavoriteChecked(id: string, expectedAddedAt: number): Promise<void> {
  await db.transaction('rw', db.favorites, async () => {
    const fav = await db.favorites.get(id);
    if (fav?.addedAt === expectedAddedAt) await db.favorites.update(id, { lastCheckedAt: Date.now() });
  });
}

// —— 配置导入导出（兼容旧版 LibreTV-Settings JSON 结构的导出格式） ——

export async function exportConfig(): Promise<string> {
  // 导出前 flush：把节流缓冲中的最新设置落盘，避免导出的是 800ms 前的旧快照
  flushPendingPersist();
  const history = await db.history.toArray();
  const settings = localStorage.getItem(PERSIST_KEY);

  const data: Record<string, unknown> = {
    viewingHistory: JSON.stringify(history),
  };
  if (settings) data[PERSIST_KEY] = settings;

  return JSON.stringify({
    name: 'LibreTV-Settings',
    time: Date.now().toString(),
    cfgVer: '2.0.0',
    data,
  });
}

export async function importConfig(content: string): Promise<void> {
  const config = JSON.parse(content) as {
    name?: string;
    data?: Record<string, string>;
  };
  if (config.name !== 'LibreTV-Settings') throw new Error('配置文件格式不正确');
  const data = config.data || {};

  if (typeof data[PERSIST_KEY] === 'string') {
    // 关键：先 flush 节流缓冲中的旧状态再写导入配置，否则缓冲会在
    // 之后 flush 时用导入前的旧状态覆盖刚写入的配置（导入静默丢失）
    flushPendingPersist();
    localStorage.setItem(PERSIST_KEY, data[PERSIST_KEY]);
  }

  if (typeof data['viewingHistory'] === 'string') {
    // 兼容旧版历史结构（含全集 URL 列表），只迁移定位信息
    const legacy = JSON.parse(data['viewingHistory']) as Record<string, unknown>[];
    for (const item of legacy.slice(0, MAX_HISTORY)) {
      const sourceKey = String(item.sourceCode || item.sourceName || '');
      const vodId = String(item.vod_id || '');
      const title = String(item.title || '未知视频');
      if (!sourceKey || !vodId) continue;
      const totalEpisodes = Array.isArray(item.episodes) ? item.episodes.length : 0;
      await upsertHistory({
        sourceKey,
        vodId,
        title,
        episodeIndex: typeof item.episodeIndex === 'number' ? item.episodeIndex : 0,
        totalEpisodes,
        playbackPosition: typeof item.playbackPosition === 'number' ? item.playbackPosition : 0,
        duration: typeof item.duration === 'number' ? item.duration : 0,
        timestamp: typeof item.timestamp === 'number' ? item.timestamp : Date.now(),
      });
    }
  }
}

export type { SourceConfig };
