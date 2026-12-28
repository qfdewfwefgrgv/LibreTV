import { db, deleteDownloadedChunks, type DownloadEpisode, type DownloadTaskEntry } from './db';

const LEASE_MS = 90_000;
export const DOWNLOAD_HEARTBEAT_MS = 15_000;

export interface BatchDownloadEpisode {
  url: string;
  title: string;
  episode: DownloadEpisode;
}

export async function queueEpisodeDownloads(
  episodes: BatchDownloadEpisode[],
  ownerId: string,
  destination: 'app' | 'browser',
  preferredHeight: number,
  isCurrentAccount: () => boolean,
) {
  return db.transaction('rw', db.downloads, db.downloadedFiles, async () => {
    const key = (episode: DownloadEpisode) => JSON.stringify([episode.id, episode.index]);
    const existing = new Map<string, 'skipped' | 'failed'>();
    await db.downloads.filter((task) => task.ownerId === ownerId).each((task) => {
      if (!task.episode || (task.status === 'completed' && task.destination === 'app')) return;
      const episodeKey = key(task.episode);
      if (task.status !== 'error') existing.set(episodeKey, 'skipped');
      else if (!existing.has(episodeKey)) existing.set(episodeKey, 'failed');
    });
    await db.downloadedFiles.where('ownerId').equals(ownerId).each((file) => {
      if (file.episode) existing.set(key(file.episode), 'skipped');
    });

    if (!isCurrentAccount()) throw new DOMException('登录状态已改变', 'AbortError');
    const result = { queued: 0, skipped: 0, failed: 0 };
    const tasks: DownloadTaskEntry[] = [];
    const now = Date.now();
    for (const item of episodes) {
      const episodeKey = key(item.episode);
      const duplicate = existing.get(episodeKey);
      if (duplicate) {
        result[duplicate]++;
        continue;
      }
      tasks.push({
        ...item,
        id: `dl_${now}_${Math.random().toString(36).slice(2, 12)}`,
        ownerId, destination, preferredHeight, format: 'MP4',
        status: destination === 'app' ? 'waiting' : 'paused',
        createdAt: now, updatedAt: now, finished: 0, total: 0, errorNum: 0,
      });
      existing.set(episodeKey, 'skipped');
    }
    if (tasks.length) {
      await db.downloads.bulkAdd(tasks);
      if (!isCurrentAccount()) throw new DOMException('登录状态已改变', 'AbortError');
    }
    result.queued = tasks.length;
    return result;
  });
}

/** 浏览器支持 Web Locks 时，关闭标签页会立即释放锁。旧 WebView 通过 IndexedDB 有效期恢复。 */
export async function withDownloadTaskLock<T>(
  id: string,
  work: (exclusive: boolean) => Promise<T>,
): Promise<T | undefined> {
  if (!navigator.locks) return work(false);
  return navigator.locks.request(`libretv-download:${id}`, { ifAvailable: true }, (lock) => (
    lock ? work(true) : undefined
  ));
}

export function canRecoverDownload(entry: DownloadTaskEntry, exclusive: boolean, now = Date.now()): boolean {
  return exclusive || !entry.runId || (entry.leaseUntil ?? 0) <= now;
}

/** 读、判断和更新在同一事务内执行，后台旧任务无法覆盖恢复后的记录。 */
export async function changeDownloadTask(
  id: string,
  change: (entry: DownloadTaskEntry) => Partial<DownloadTaskEntry> | 'delete' | null,
): Promise<boolean> {
  return db.transaction('rw', db.downloads, async () => {
    const entry = await db.downloads.get(id);
    if (!entry) return false;
    const result = change(entry);
    if (!result) return false;
    if (result === 'delete') await db.downloads.delete(id);
    else await db.downloads.update(id, { ...result, updatedAt: Date.now() });
    return true;
  });
}

export function updateDownloadRun(
  id: string,
  runId: string,
  fields: Partial<DownloadTaskEntry>,
): Promise<boolean> {
  return changeDownloadTask(id, (entry) => entry.runId === runId ? fields : null);
}

export function downloadLeaseUntil(): number {
  return Date.now() + LEASE_MS;
}

export async function discardAbandonedDownload(runId: string | undefined) {
  if (!runId || await db.downloadedFiles.get(runId)) return;
  await deleteDownloadedChunks(runId).catch(() => {});
}
