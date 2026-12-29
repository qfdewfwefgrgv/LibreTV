'use client';

/**
 * 用户行为记忆系统（我的记忆 / 足迹时间线）
 *
 * 自动记录用户在 LibreTV 内的核心活动：
 * - watch    看过的电影 / 剧集 / 本地离线影片（含进度百分比、集数、续播链接）
 * - game     玩过的游戏（含游玩次数、最高战绩/通关数、直达开玩链接）
 * - download 下载完成的影片
 * - favorite 收藏的影片
 * - search   搜索过的片名
 * - map      浏览过的世界实景地点
 * - note     用户主动写下的想看清单 / 备忘记忆
 *
 * 存储于 localStorage（`libretv:user-memory:v1`），上限 260 条（<55KB），
 * 登录账号后通过 cloud-sync 自动跨手机 App / Windows / 网页同步。
 */

import { db } from './db';
import { buildWatchUrl } from './utils';
import { JIANGHU_NAME, JIANGHU_SAVE_KEY } from './jianghu-meta';

export type MemoryKind = 'watch' | 'game' | 'download' | 'favorite' | 'search' | 'map' | 'note';

export interface MemoryEvent {
  id: string;
  kind: MemoryKind;
  title: string;
  detail?: string;
  tag?: string;
  href?: string;
  percent?: number;
  count: number;
  firstAt: number;
  lastAt: number;
}

export interface RecordMemoryInput {
  id: string;
  kind: MemoryKind;
  title: string;
  detail?: string;
  tag?: string;
  href?: string;
  percent?: number;
  at?: number;
  /** 是否递增交互次数（默认：距离上次超过 3 分钟或新条目时 +1） */
  incrementCount?: boolean;
}

export interface UserMemorySummary {
  total: number;
  counts: Record<MemoryKind, number>;
  activeDays: number;
  topGenres: { label: string; count: number }[];
  topGame?: MemoryEvent;
  latestWatch?: MemoryEvent;
  summaryText: string;
  aiPromptText: string;
}

export const USER_MEMORY_STORAGE_KEY = 'libretv:user-memory:v1';
export const USER_MEMORY_CHANGED_EVENT = 'libretv:user-memory-changed';

const MAX_MEMORIES = 260;
const COUNT_COOLDOWN_MS = 3 * 60 * 1000;

export const MEMORY_KIND_META: Record<MemoryKind, { label: string; emoji: string; actionLabel: string }> = {
  watch: { label: '观影', emoji: '🎬', actionLabel: '继续看' },
  game: { label: '游戏', emoji: '🎮', actionLabel: '继续玩' },
  download: { label: '下载', emoji: '📥', actionLabel: '去片库' },
  favorite: { label: '收藏', emoji: '⭐', actionLabel: '去看片' },
  search: { label: '搜索', emoji: '🔍', actionLabel: '再搜一次' },
  map: { label: '地图', emoji: '🗺️', actionLabel: '看地图' },
  note: { label: '备忘', emoji: '📝', actionLabel: '去搜索' },
};

const VALID_KINDS = new Set<string>(Object.keys(MEMORY_KIND_META));

function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw ?? '').trim().slice(0, maxLen);
}

export function readMemories(): MemoryEvent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(USER_MEMORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is MemoryEvent =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              VALID_KINDS.has(item.kind) &&
              typeof item.title === 'string' &&
              typeof item.lastAt === 'number'
          )
      )
      .sort((a, b) => b.lastAt - a.lastAt);
  } catch {
    return [];
  }
}

function writeMemories(items: MemoryEvent[]): void {
  if (typeof window === 'undefined') return;
  const trimmed = items
    .slice()
    .sort((a, b) => b.lastAt - a.lastAt)
    .slice(0, MAX_MEMORIES);
  try {
    window.localStorage.setItem(USER_MEMORY_STORAGE_KEY, JSON.stringify(trimmed));
    window.dispatchEvent(new CustomEvent(USER_MEMORY_CHANGED_EVENT));
  } catch {
    /* localStorage 写满或隐私模式忽略 */
  }
}

/** 纯函数合并单条记忆（便于单元测试与确定性去重） */
export function mergeMemoryEvent(list: MemoryEvent[], input: RecordMemoryInput): MemoryEvent[] {
  const id = sanitizeText(input.id, 140);
  const title = sanitizeText(input.title, 120);
  if (!id || !title || !VALID_KINDS.has(input.kind)) return list;

  const now = typeof input.at === 'number' && Number.isFinite(input.at) && input.at > 0 ? Math.floor(input.at) : Date.now();
  const detail = input.detail ? sanitizeText(input.detail, 140) : undefined;
  const tag = input.tag ? sanitizeText(input.tag, 32) : undefined;
  const href = input.href ? sanitizeText(input.href, 320) : undefined;
  const percent =
    typeof input.percent === 'number' && Number.isFinite(input.percent)
      ? Math.max(0, Math.min(100, Math.round(input.percent)))
      : undefined;

  const next = list.slice();
  const idx = next.findIndex((item) => item.id === id);
  if (idx >= 0) {
    const prev = next[idx];
    const shouldBump = input.incrementCount ?? (now - prev.lastAt >= COUNT_COOLDOWN_MS);
    next[idx] = {
      ...prev,
      title,
      detail: detail ?? prev.detail,
      tag: tag ?? prev.tag,
      href: href ?? prev.href,
      percent: percent !== undefined ? Math.max(prev.percent ?? 0, percent) : prev.percent,
      count: prev.count + (shouldBump ? 1 : 0),
      firstAt: Math.min(prev.firstAt, now),
      lastAt: Math.max(prev.lastAt, now),
    };
  } else {
    next.unshift({
      id,
      kind: input.kind,
      title,
      detail,
      tag,
      href,
      percent,
      count: 1,
      firstAt: now,
      lastAt: now,
    });
  }

  return next.sort((a, b) => b.lastAt - a.lastAt).slice(0, MAX_MEMORIES);
}

/** 记录或更新一条用户记忆 */
export function recordMemory(input: RecordMemoryInput): void {
  if (typeof window === 'undefined') return;
  const current = readMemories();
  const updated = mergeMemoryEvent(current, input);
  writeMemories(updated);
}

/** 用户手动添加一条想看/备忘记忆 */
export function addMemoryNote(title: string, detail?: string): MemoryEvent | null {
  const cleanTitle = sanitizeText(title, 120);
  if (!cleanTitle) return null;
  const now = Date.now();
  const id = `note:${now}:${Math.random().toString(36).slice(2, 7)}`;
  recordMemory({
    id,
    kind: 'note',
    title: cleanTitle,
    detail: detail ? sanitizeText(detail, 140) : '个人想看 / 备忘',
    href: `/?s=${encodeURIComponent(cleanTitle)}`,
    at: now,
  });
  return readMemories().find((m) => m.id === id) ?? null;
}

export function removeMemory(id: string): void {
  if (typeof window === 'undefined') return;
  const next = readMemories().filter((item) => item.id !== id);
  writeMemories(next);
}

export function clearAllMemories(): void {
  if (typeof window === 'undefined') return;
  writeMemories([]);
}

/** 过滤并按时间倒序返回记忆列表 */
export function filterMemories(
  items: MemoryEvent[],
  options?: { kind?: MemoryKind | 'all'; query?: string }
): MemoryEvent[] {
  const kind = options?.kind ?? 'all';
  const q = (options?.query ?? '').trim().toLowerCase();
  return items.filter((item) => {
    if (kind !== 'all' && item.kind !== kind) return false;
    if (!q) return true;
    return `${item.title} ${item.detail ?? ''} ${item.tag ?? ''}`.toLowerCase().includes(q);
  });
}

/** 生成用户的观影、游戏与探索记忆画像（纯函数） */
export function summarizeUserMemory(items: MemoryEvent[]): UserMemorySummary {
  const counts: Record<MemoryKind, number> = {
    watch: 0,
    game: 0,
    download: 0,
    favorite: 0,
    search: 0,
    map: 0,
    note: 0,
  };
  const daySet = new Set<string>();
  const genreCounts = new Map<string, number>();
  let topGame: MemoryEvent | undefined;
  let latestWatch: MemoryEvent | undefined;

  for (const item of items) {
    counts[item.kind]++;
    const d = new Date(item.lastAt);
    if (!Number.isNaN(d.getTime())) {
      daySet.add(`${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`);
    }
    if (item.kind === 'watch') {
      if (!latestWatch || item.lastAt > latestWatch.lastAt) latestWatch = item;
      if (item.tag) genreCounts.set(item.tag, (genreCounts.get(item.tag) ?? 0) + 1);
    }
    if (item.kind === 'game') {
      if (!topGame || item.count > topGame.count || (item.count === topGame.count && item.lastAt > topGame.lastAt)) {
        topGame = item;
      }
    }
  }

  const topGenres = [...genreCounts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);

  const bits: string[] = [];
  if (counts.watch > 0) {
    const gText = topGenres.length > 0 ? `，偏爱${topGenres.slice(0, 2).map((g) => g.label).join('、')}` : '';
    bits.push(`看过 ${counts.watch} 部影片${gText}`);
  }
  if (counts.game > 0) {
    bits.push(`玩过 ${counts.game} 款游戏${topGame ? `（最常玩《${topGame.title}》）` : ''}`);
  }
  if (counts.download > 0) bits.push(`离线缓存过 ${counts.download} 部`);
  if (counts.search > 0) bits.push(`搜索过 ${counts.search} 次关键词`);

  const summaryText =
    bits.length > 0
      ? `累计记录 ${items.length} 条足迹（活跃 ${daySet.size} 天）：${bits.join('，')}。`
      : '还没有留下足迹。去搜部片、开局小游戏或记录一条想看清单，这里会自动为你记住。';

  const recentWatches = items.filter((i) => i.kind === 'watch').slice(0, 6).map((i) => `《${i.title}》${i.percent ? `(已看${i.percent}%)` : ''}`);
  const recentGames = items.filter((i) => i.kind === 'game').slice(0, 5).map((i) => `《${i.title}》${i.detail ? `(${i.detail})` : ''}`);
  const aiPromptText = [
    '以下是我在 LibreTV 的个人兴趣记忆：',
    topGenres.length ? `- 偏爱题材：${topGenres.map((g) => g.label).join('、')}` : '',
    recentWatches.length ? `- 最近看过的影片：${recentWatches.join('、')}` : '',
    recentGames.length ? `- 最近玩过的游戏：${recentGames.join('、')}` : '',
    '请根据我的口味，推荐 5 部近几年高口碑新片（避开老旧烂片）并简述推荐理由。',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    total: items.length,
    counts,
    activeDays: daySet.size,
    topGenres,
    topGame,
    latestWatch,
    summaryText,
    aiPromptText,
  };
}

const GAME_NAME_MAP: Record<string, string> = {
  sanguosha: '三国杀（简化版）',
  match3: '开心消消乐',
  minesweeper: '扫雷',
  gomoku: '五子棋',
  beanprincess: '豆公主',
  chess: '国际象棋',
  xiangqi: '中国象棋',
  runner: '奶龙快跑',
  carrot: '保卫萝卜',
  autochess: '云顶自走棋',
  jianghu: JIANGHU_NAME,
  survivor: '星火突围',
};

/**
 * 首次进入「我的记忆」时自动回填本机已有的观看历史、收藏、搜索词与游戏进度，
 * 不会覆盖已有记录，也不会重复计次。
 */
export async function hydrateMemoryFromExistingStores(): Promise<MemoryEvent[]> {
  if (typeof window === 'undefined') return [];
  let list = readMemories();
  const existingIds = new Set(list.map((m) => m.id));
  let changed = false;

  const addIfMissing = (input: RecordMemoryInput) => {
    if (existingIds.has(input.id)) return;
    existingIds.add(input.id);
    list = mergeMemoryEvent(list, { ...input, incrementCount: false });
    changed = true;
  };

  try {
    const [history, favorites, searches] = await Promise.all([
      db.history.orderBy('timestamp').reverse().limit(40).toArray(),
      db.favorites.orderBy('addedAt').reverse().limit(30).toArray(),
      db.searchHistory.orderBy('timestamp').reverse().limit(15).toArray(),
    ]);

    for (const h of history) {
      const pos = h.playbackPosition ?? 0;
      const pct = h.duration && h.duration > 0 && pos > 0 ? Math.min(100, Math.round((pos / h.duration) * 100)) : undefined;
      addIfMissing({
        id: `watch:${h.sourceKey}:${h.vodId}`,
        kind: 'watch',
        title: h.title,
        detail: `${h.episodeIndex !== undefined ? `第 ${h.episodeIndex + 1} 集` : '正片'}${pct ? ` · 已看 ${pct}%` : ''}`,
        href: buildWatchUrl({
          sourceKey: h.sourceKey,
          vodId: h.vodId,
          index: h.episodeIndex ?? 0,
          title: h.title,
        }),
        percent: pct,
        at: h.timestamp || Date.now(),
      });
    }

    for (const f of favorites) {
      addIfMissing({
        id: `favorite:${f.sourceKey}:${f.vodId}`,
        kind: 'favorite',
        title: f.title,
        detail: f.totalEpisodes ? `共 ${f.totalEpisodes} 集 · 已收藏` : '已收藏影片',
        href: buildWatchUrl({
          sourceKey: f.sourceKey,
          vodId: f.vodId,
          index: f.episodeIndex ?? 0,
          title: f.title,
        }),
        at: f.updatedAt ?? f.addedAt ?? Date.now(),
      });
    }

    for (const s of searches) {
      addIfMissing({
        id: `search:${s.text.toLowerCase()}`,
        kind: 'search',
        title: s.text,
        detail: '站内搜片记录',
        href: `/?s=${encodeURIComponent(s.text)}`,
        at: s.timestamp || Date.now(),
      });
    }
  } catch {
    /* IndexedDB 不可用时跳过 */
  }

  // 回填本地游戏记录
  try {
    const recentRaw = window.localStorage.getItem('libretv:recent-games:v1');
    if (recentRaw) {
      const ids = JSON.parse(recentRaw);
      if (Array.isArray(ids)) {
        ids.forEach((gid, idx2) => {
          if (typeof gid === 'string' && GAME_NAME_MAP[gid]) {
            addIfMissing({
              id: `game:${gid}`,
              kind: 'game',
              title: GAME_NAME_MAP[gid],
              detail: '最近游玩过',
              tag: '游戏盒',
              href: `/game?play=${encodeURIComponent(gid)}`,
              at: Date.now() - idx2 * 60_000,
            });
          }
        });
      }
    }

    const jhRaw = window.localStorage.getItem(JIANGHU_SAVE_KEY);
    if (jhRaw) {
      const jh = JSON.parse(jhRaw) as { playerName?: string; hero?: { level?: number }; lastIdle?: number };
      if (jh?.hero) {
        addIfMissing({
          id: 'game:jianghu',
          kind: 'game',
          title: JIANGHU_NAME,
          detail: `${jh.playerName || '侠客'} · Lv.${jh.hero.level ?? 1}`,
          tag: '剧情 RPG',
          href: '/game?play=jianghu',
          at: jh.lastIdle || Date.now(),
        });
      }
    }

    const survRaw = window.localStorage.getItem('libretv:survivor:best:v1');
    if (survRaw) {
      const sv = JSON.parse(survRaw) as { bestKills?: number; bestSec?: number };
      if ((sv.bestKills ?? 0) > 0) {
        addIfMissing({
          id: 'game:survivor',
          kind: 'game',
          title: '星火突围',
          detail: `最高击杀 ${sv.bestKills} · 存活 ${sv.bestSec ?? 0} 秒`,
          tag: '肉鸽动作',
          href: '/game?play=survivor',
        });
      }
    }

    const xqRaw = window.localStorage.getItem('libretv:xiangqi:puzzles:v1');
    if (xqRaw) {
      const solved = JSON.parse(xqRaw);
      if (Array.isArray(solved) && solved.length > 0) {
        addIfMissing({
          id: 'game:xiangqi',
          kind: 'game',
          title: '中国象棋',
          detail: `残局已通关 ${solved.length} 局`,
          tag: '棋类',
          href: '/game?play=xiangqi',
        });
      }
    }
  } catch {
    /* ignore */
  }

  if (changed) writeMemories(list);
  return list;
}
