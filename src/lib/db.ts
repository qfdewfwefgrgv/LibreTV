import Dexie, { type EntityTable } from 'dexie';
import type { SourceConfig } from './types';
// 仅类型引入：store.ts 运行时会引用本模块，反向只取类型不会形成运行时循环
import type { LiveProbeEntry } from './store';
import { PERSIST_KEY, flushPendingPersist } from './persist-storage';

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

export interface DownloadTaskEntry {
  id: string;
  /** 播放页 m3u8 地址（直连或代理形式，入队时的原样） */
  url: string;
  title: string;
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
  title: string;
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
  /** 收藏时所在集（0 基），用于「从第 N 集继续」 */
  episodeIndex: number;
  totalEpisodes: number;
  addedAt: number;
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

export const MAX_HISTORY = 100;
export const MAX_SEARCH_HISTORY = 10;

export async function upsertHistory(entry: Omit<HistoryEntry, 'id'>): Promise<void> {
  const id = `${entry.sourceKey}_${entry.vodId}`;
  const existing = await db.history.get(id);
  const merged: HistoryEntry = {
    ...existing,
    ...entry,
    id,
    playbackPosition: entry.playbackPosition > 10 ? entry.playbackPosition : existing?.playbackPosition ?? 0,
    duration: entry.duration || existing?.duration || 0,
    timestamp: Date.now(),
  };
  await db.history.put(merged);
  // 淘汰最旧记录
  const count = await db.history.count();
  if (count > MAX_HISTORY) {
    const oldest = await db.history.orderBy('timestamp').limit(count - MAX_HISTORY).toArray();
    await db.history.bulkDelete(oldest.map((o) => o.id));
  }
}

export async function updateHistoryProgress(
  sourceKey: string,
  vodId: string,
  position: number,
  duration: number
): Promise<void> {
  const id = `${sourceKey}_${vodId}`;
  const existing = await db.history.get(id);
  if (!existing) return;
  if (Math.abs(existing.playbackPosition - position) < 2 && Math.abs(existing.duration - duration) < 2) return;
  await db.history.update(id, {
    playbackPosition: position,
    duration,
    timestamp: Date.now(),
  });
}

export async function removeHistory(sourceKey: string, vodId: string): Promise<void> {
  await db.history.delete(`${sourceKey}_${vodId}`);
}

export async function clearAllHistory(): Promise<void> {
  // 一并清进度表：否则从历史重新打开时可能取到已清空的旧进度
  await Promise.all([db.history.clear(), db.progress.clear()]);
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
}

export async function clearProgress(sourceKey: string, vodId: string, episodeIndex: number): Promise<void> {
  await db.progress.delete(progressKeyOf(sourceKey, vodId, episodeIndex));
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
}

export async function removeSearchHistory(text: string): Promise<void> {
  await db.searchHistory.delete(text);
}

export async function clearSearchHistory(): Promise<void> {
  await db.searchHistory.clear();
}

/** 撤销「清空搜索记录」：按原时间戳回填，保持原有顺序 */
export async function restoreSearchHistory(entries: SearchHistoryEntry[]): Promise<void> {
  if (entries.length === 0) return;
  await db.searchHistory.bulkPut(entries);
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

/** 列出已下载文件（含 blob，新→旧排序） */
export async function listDownloadedFiles(): Promise<DownloadedFileEntry[]> {
  const rows = await db.downloadedFiles.orderBy('createdAt').reverse().toArray();
  return rows;
}

export async function removeDownloadedFile(id: string): Promise<void> {
  await Promise.all([db.downloadedFiles.delete(id), deleteDownloadedChunks(id)]);
  notifyDownloadedFilesChanged();
}

export async function clearDownloadedFiles(): Promise<void> {
  await Promise.all([db.downloadedFiles.clear(), db.downloadChunks.clear()]);
  notifyDownloadedFilesChanged();
}

/**
 * 片库列表用的元信息（**不含 blob**）。
 * 直接 listDownloadedFiles() 会把每个视频的整包字节都拉进内存——
 * 存了 5 部 2GB 影片就是 10GB，列表页必崩。这里用游标只挑元字段，
 * 播放时再按 id 单独取本体。
 */
export async function listDownloadedFilesMeta(): Promise<DownloadedFileMeta[]> {
  const out: DownloadedFileMeta[] = [];
  await db.downloadedFiles
    .orderBy('createdAt')
    .reverse()
    .each((row) => {
      out.push({
        id: row.id,
        title: row.title,
        filename: row.filename,
        mime: row.mime,
        bytes: row.bytes,
        createdAt: row.createdAt,
      });
    });
  return out;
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
export async function getDownloadedFileBlob(id: string): Promise<Blob | null> {
  const row = await db.downloadedFiles.get(id);
  if (!row) return null;
  if (!row.chunked) return row.blob;
  const chunks = await db.downloadChunks.where('fileId').equals(id).sortBy('index');
  if (chunks.length === 0) return null;
  // 缺失分片会导致视频损坏：宁可明确报「文件不完整」，也不要拼出个能播一半的坏片
  if (row.chunkCount && chunks.length < row.chunkCount) return null;
  // 只取元信息记录的数量，忽略异常残留的多余分片
  const parts = row.chunkCount ? chunks.slice(0, row.chunkCount) : chunks;
  return new Blob(parts.map((c) => c.blob), { type: row.mime });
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
  await db.favorites.put({
    ...entry,
    id: favoriteId(entry.sourceKey, entry.vodId),
    addedAt: Date.now(),
  });
  const count = await db.favorites.count();
  if (count > MAX_FAVORITES) {
    const oldest = await db.favorites.orderBy('addedAt').limit(count - MAX_FAVORITES).toArray();
    await db.favorites.bulkDelete(oldest.map((o) => o.id));
  }
}

export async function removeFavorite(sourceKey: string, vodId: string): Promise<void> {
  await db.favorites.delete(favoriteId(sourceKey, vodId));
}

export async function isFavorited(sourceKey: string, vodId: string): Promise<boolean> {
  return (await db.favorites.get(favoriteId(sourceKey, vodId))) !== undefined;
}

/** 收藏时同步一次定位信息（看到第几集），但不改变收藏顺序 */
export async function updateFavoritePosition(
  sourceKey: string,
  vodId: string,
  episodeIndex: number,
  totalEpisodes: number
): Promise<void> {
  const id = favoriteId(sourceKey, vodId);
  const existing = await db.favorites.get(id);
  if (!existing) return;
  if (existing.episodeIndex === episodeIndex && existing.totalEpisodes === totalEpisodes) return;
  await db.favorites.update(id, { episodeIndex, totalEpisodes });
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
