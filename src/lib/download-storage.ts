import type { DownloadedFileMeta, DownloadTaskEntry } from './db';
import type { SaveEnvironment } from './download-saver';
import type { SessionUser } from './types';

export function downloadAccountId(verified: boolean, user: SessionUser | null): string | null {
  return verified && user && user.role !== 'guest' && user.sub ? user.sub : null;
}

export function taskIsVisible(task: DownloadTaskEntry, env: SaveEnvironment, owner: string | null): boolean {
  if (env === 'app') return Boolean(owner && task.destination === 'app' && task.ownerId === owner);
  return task.destination !== 'app' && (!task.ownerId || task.ownerId === owner);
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
  return [...groups.values()];
}
