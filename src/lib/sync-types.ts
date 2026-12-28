/**
 * 账号云同步协议（服务端 /api/sync 与客户端 cloud-sync 共用）。
 *
 * 同步粒度是「一条记录一行」：kind 区分数据类型，itemId 是记录主键
 * （history/favorite 用 `${sourceKey}_${vodId}`，progress 用 `${sourceKey}_${vodId}_${index}`，
 * search 用搜索词，settings 固定为 `app`）。
 * 冲突用最后写入者胜（LWW）：比较 updatedAt，删除以 deleted 墓碑表示。
 */

export type SyncKind = 'history' | 'favorite' | 'progress' | 'search' | 'settings' | 'game' | 'bookmark' | 'watchlist';

export const SYNC_KINDS: SyncKind[] = ['history', 'favorite', 'progress', 'search', 'settings', 'game', 'bookmark', 'watchlist'];

export interface SyncChange {
  kind: SyncKind;
  itemId: string;
  /** JSON 序列化后的记录；deleted=true 时可为空串 */
  data: string;
  /** 记录最后修改时间（epoch ms） */
  updatedAt: number;
  /** 墓碑：表示该记录已被删除 */
  deleted?: boolean;
}

export interface SyncRow {
  kind: SyncKind;
  itemId: string;
  data: string;
  updatedAt: number;
  deleted: boolean;
}

/** 各类型保留的最大行数（服务端裁剪，与客户端本地上限同口径） */
export const SYNC_LIMITS: Record<SyncKind, number> = {
  history: 100,
  favorite: 500,
  progress: 500,
  search: 10,
  settings: 1,
  game: 20,
  bookmark: 500,
  watchlist: 300,
};

/** 墓碑保留期：超过后服务端清理，避免删除记录无限增长 */
export const SYNC_TOMBSTONE_TTL_MS = 60 * 24 * 60 * 60 * 1000;

export function isSyncKind(value: unknown): value is SyncKind {
  return typeof value === 'string' && (SYNC_KINDS as string[]).includes(value);
}
