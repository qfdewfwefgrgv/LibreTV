import { db } from './db';
import type { SyncChange, SyncRow } from './sync-types';
import {
  makeBookmarkItem,
  parseBookmarkDetails,
  parseBookmarkItemId,
  upsertWatchBookmark,
  watchBookmarkKey,
  type WatchBookmarkItem,
  type WatchBookmarkTarget,
} from './watch-bookmarks';

export const BOOKMARK_SYNC_BATCH = 100;
export const BOOKMARK_CHANGED_EVENT = 'libretv:bookmark-changed';

function notifyBookmarkChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(BOOKMARK_CHANGED_EVENT));
}

export async function saveWatchBookmark(
  ownerId: string, target: WatchBookmarkTarget, position: number, note: string, title: string,
): Promise<'saved' | 'limit' | 'invalid'> {
  if (!Number.isFinite(position) || position < 0) return 'invalid';
  const seconds = Math.floor(position);
  const episodeKey = watchBookmarkKey(ownerId, target.sourceKey, target.vodId, target.index);
  const result = await db.transaction('rw', db.watchBookmarkItems, async () => {
    const items = await db.watchBookmarkItems.where('episodeKey').equals(episodeKey).toArray();
    const bookmarks = upsertWatchBookmark(items.filter((item) => !item.deleted), position, note);
    if (!bookmarks) return 'limit' as const;
    const bookmark = bookmarks.find((item) => item.seconds === seconds)!;
    const previous = items.find((item) => item.seconds === seconds);
    const item = makeBookmarkItem(ownerId, target, bookmark, title, Math.max(Date.now(), (previous?.updatedAt ?? 0) + 1), true);
    if (!parseBookmarkItemId(item.itemId)) return 'invalid' as const;
    await db.watchBookmarkItems.put(item);
    return 'saved' as const;
  });
  if (result === 'saved') notifyBookmarkChanged();
  return result;
}

export async function deleteWatchBookmark(ownerId: string, key: string): Promise<void> {
  await db.transaction('rw', db.watchBookmarkItems, async () => {
    const current = await db.watchBookmarkItems.get(key);
    if (!current || current.ownerId !== ownerId || current.deleted) return;
    await db.watchBookmarkItems.put({
      ...current, title: '', note: '', deleted: true, pending: true,
      updatedAt: Math.max(Date.now(), current.updatedAt + 1),
    });
  });
  notifyBookmarkChanged();
}

export async function collectBookmarkSnapshot(ownerId: string) {
  const items = await db.watchBookmarkItems.where('ownerId').equals(ownerId).toArray();
  const versions = new Map(items.map((item) => [item.itemId, item.updatedAt]));
  const changes: SyncChange[] = items.filter((item) => item.pending && parseBookmarkItemId(item.itemId) !== null)
    .slice(0, BOOKMARK_SYNC_BATCH).map(({ itemId, updatedAt, deleted, title, note }) => ({
      kind: 'bookmark', itemId, updatedAt, deleted, data: deleted ? '' : JSON.stringify({ title, note }),
    }));
  return { versions, changes };
}

export async function applyBookmarkRows(
  ownerId: string, rows: SyncRow[], snapshot: Awaited<ReturnType<typeof collectBookmarkSnapshot>>,
): Promise<void> {
  const sent = new Map(snapshot.changes.map((change) => [change.itemId, change.updatedAt]));
  const remote = new Map<string, WatchBookmarkItem>();
  for (const row of rows) {
    if (row.kind !== 'bookmark') continue;
    const target = parseBookmarkItemId(row.itemId);
    const details = row.deleted ? { note: '', title: '' } : parseBookmarkDetails(row.data);
    if (!target || !details) continue;
    remote.set(row.itemId, makeBookmarkItem(
      ownerId, target, { seconds: target.seconds, note: details.note }, details.title, row.updatedAt, false, row.deleted,
    ));
  }
  await db.transaction('rw', db.watchBookmarkItems, async () => {
    const current = await db.watchBookmarkItems.where('ownerId').equals(ownerId).toArray();
    const expiredKeys: string[] = [];
    for (const item of current) {
      const incoming = remote.get(item.itemId);
      if ((item.pending && sent.get(item.itemId) !== item.updatedAt)
        || (incoming && incoming.updatedAt < item.updatedAt && !item.pending)) {
        remote.delete(item.itemId);
      } else if (!incoming && snapshot.versions.get(item.itemId) === item.updatedAt) {
        expiredKeys.push(item.key);
      }
    }
    await db.watchBookmarkItems.bulkPut([...remote.values()]);
    await db.watchBookmarkItems.bulkDelete(expiredKeys);
  });
}
