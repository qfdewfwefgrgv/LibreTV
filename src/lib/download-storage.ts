import type { DownloadTaskEntry } from './db';
import type { SaveEnvironment } from './download-saver';
import type { SessionUser } from './types';

export function downloadAccountId(verified: boolean, user: SessionUser | null): string | null {
  return verified && user && user.role !== 'guest' && user.sub ? user.sub : null;
}

export function taskIsVisible(task: DownloadTaskEntry, env: SaveEnvironment, owner: string | null): boolean {
  if (env === 'app') return Boolean(owner && task.destination === 'app' && task.ownerId === owner);
  return task.destination !== 'app' && (!task.ownerId || task.ownerId === owner);
}
