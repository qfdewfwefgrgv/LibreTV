import type { DownloadedFileMeta, DownloadEpisode, DownloadTaskEntry } from './db';
import type { SaveEnvironment } from './download-saver';
import type { SessionUser } from './types';
import { readOfflineFileProgress, type OfflineFileProgress } from './watch-progress';

export function downloadAccountId(verified: boolean, user: SessionUser | null): string | null {
  return verified && user && user.role !== 'guest' && user.sub ? user.sub : null;
}

export function taskIsVisible(task: DownloadTaskEntry, env: SaveEnvironment, owner: string | null): boolean {
  if (task.destination === 'app') return Boolean(owner && task.ownerId === owner);
  if (env === 'app') return false;
  return !task.ownerId || task.ownerId === owner;
}

export function groupDownloadedFiles(files: DownloadedFileMeta[]) {
  const groups = new Map<string, { key: string; title: string; files: DownloadedFileMeta[] }>();
  for (const file of files) {
    const key = file.episode ? `series:${file.episode.id}` : `file:${file.id}`;
    const current = groups.get(key);
    if (current) current.files.push(file);
    else groups.set(key, { key, title: file.episode?.title ?? file.title, files: [file] });
  }
  for (const group of groups.values()) {
    group.files.sort((a, b) => (a.episode?.index ?? 0) - (b.episode?.index ?? 0) || b.createdAt - a.createdAt);
  }
  return [...groups.values()].sort(
    (a, b) => Math.max(...b.files.map((file) => file.createdAt)) - Math.max(...a.files.map((file) => file.createdAt))
  );
}

function seriesResumeKey(ownerId: string, seriesId: string): string {
  return `libretv-offline-series-${JSON.stringify([ownerId, seriesId])}`;
}

export function readOfflineSeriesFile(ownerId: string, seriesId: string): string | null {
  try {
    return localStorage.getItem(seriesResumeKey(ownerId, seriesId));
  } catch {
    return null;
  }
}

export function rememberOfflineSeriesFile(ownerId: string, seriesId: string, fileId: string): void {
  try {
    localStorage.setItem(seriesResumeKey(ownerId, seriesId), fileId);
  } catch {
    /* Browser storage may be unavailable. */
  }
}

type LocalPlayback = { file: DownloadedFileMeta; progress: OfflineFileProgress };

function latestWatched(entries: LocalPlayback[]): LocalPlayback | undefined {
  return entries.filter(({ progress }) => progress.position > 0)
    .sort((a, b) => (b.progress.updatedAt ?? 0) - (a.progress.updatedAt ?? 0))[0];
}

function preferredCopy(entries: LocalPlayback[]): LocalPlayback | undefined {
  return latestWatched(entries.filter(({ progress }) => progress.percent < 100)) ?? entries[0];
}

export function getOfflineLibraryPlayback(
  files: DownloadedFileMeta[],
  lastFileId: string | null,
  readProgress = readOfflineFileProgress,
) {
  const entries = files.map((file) => ({ file, progress: readProgress(file.id) }));
  const first = entries[0];
  if (!first) return null;
  if (!first.file.episode) return { ...first, episodeCount: 0, completedEpisodes: 0 };

  const byEpisode = new Map<number, LocalPlayback[]>();
  for (const entry of entries) {
    if (!entry.file.episode) continue;
    const index = entry.file.episode.index;
    const copies = byEpisode.get(index) ?? [];
    copies.push(entry);
    byEpisode.set(index, copies);
  }
  const remaining = [...byEpisode.entries()].filter(([, copies]) => copies.every(({ progress }) => progress.percent < 100));
  const last = entries.find(({ file }) => file.id === lastFileId) ?? latestWatched(entries);
  const lastIndex = last?.file.episode?.index;
  const following = lastIndex === undefined ? undefined : remaining.find(([index]) => index === lastIndex + 1);
  const selected = last && last.progress.percent < 100
    ? last
    : preferredCopy((following ?? remaining[0])?.[1] ?? []) ?? first;
  return { ...selected, episodeCount: byEpisode.size, completedEpisodes: byEpisode.size - remaining.length };
}

export function findAdjacentOfflineEpisode(
  files: DownloadedFileMeta[],
  episode: DownloadEpisode,
  direction: -1 | 1,
): DownloadedFileMeta | undefined {
  const copies = files.filter((file) => file.episode?.id === episode.id && file.episode.index === episode.index + direction);
  return preferredCopy(copies.map((file) => ({ file, progress: readOfflineFileProgress(file.id) })))?.file;
}

/** 首页「我的影库」点卡片后，打开当前账号片库里的本地文件 */
export function libraryPlayHref(fileId: string): string {
  return `/downloads?play=${encodeURIComponent(fileId)}`;
}
