import { db } from './db';
import { SYNC_LIMITS, type SyncChange, type SyncRow } from './sync-types';
import {
  compareWatchlistItems, parseWatchlistDetails, parseWatchlistItemId, watchlistItemId, watchlistKey,
  type WatchlistDetails, type WatchlistItem, type WatchlistTarget,
} from './watchlist';

export const WATCHLIST_SYNC_BATCH = 100;
export const WATCHLIST_CHANGED_EVENT = 'libretv:watchlist-changed';
const ORDER_STEP = 1024;

function notifyWatchlistChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(WATCHLIST_CHANGED_EVENT));
}

export async function listWatchlist(ownerId: string): Promise<WatchlistItem[]> {
  const rows = await db.watchlistItems.where('ownerId').equals(ownerId).toArray();
  return rows.filter((item) => !item.deleted).sort(compareWatchlistItems);
}

export async function addToWatchlist(ownerId: string, input: WatchlistTarget & Omit<WatchlistDetails, 'order'>) {
  const itemId = watchlistItemId(input);
  const details = parseWatchlistDetails(JSON.stringify({ ...input, order: 0 }));
  if (!parseWatchlistItemId(itemId) || !details) return 'invalid';
  const key = watchlistKey(ownerId, itemId);
  const result = await db.transaction('rw', db.watchlistItems, async () => {
    const previous = await db.watchlistItems.get(key);
    if (previous && !previous.deleted) return 'exists';
    const list = await listWatchlist(ownerId);
    if (list.length >= SYNC_LIMITS.watchlist) return 'limit';
    await db.watchlistItems.put({
      ...details, key, ownerId, itemId, sourceKey: input.sourceKey, vodId: input.vodId,
      order: (list[0]?.order ?? ORDER_STEP) - ORDER_STEP,
      updatedAt: Math.max(Date.now(), (previous?.updatedAt ?? 0) + 1), pending: true, deleted: false,
    });
    return 'added';
  });
  if (result === 'added') notifyWatchlistChanged();
  return result;
}

export async function removeFromWatchlist(ownerId: string, itemId: string) {
  const removed = await db.transaction('rw', db.watchlistItems, async () => {
    const item = await db.watchlistItems.get(watchlistKey(ownerId, itemId));
    if (!item || item.deleted) return false;
    await db.watchlistItems.put({
      ...item, title: '', sourceUrl: undefined, detail: undefined, deleted: true, pending: true,
      updatedAt: Math.max(Date.now(), item.updatedAt + 1),
    });
    return true;
  });
  if (removed) notifyWatchlistChanged();
}

export async function moveWatchlistItem(ownerId: string, itemId: string, direction: -1 | 1) {
  const changed = await db.transaction('rw', db.watchlistItems, async () => {
    const items = await listWatchlist(ownerId);
    const index = items.findIndex((item) => item.itemId === itemId);
    const to = index + direction;
    if (index < 0 || to < 0 || to >= items.length) return false;
    const [moved] = items.splice(index, 1);
    items.splice(to, 0, moved);
    const before = items[to - 1]?.order;
    const after = items[to + 1]?.order;
    const order = before === undefined ? after - ORDER_STEP
      : after === undefined ? before + ORDER_STEP : (before + after) / 2;
    const now = Date.now();
    const applyOrder = (entry: WatchlistItem, next: number): WatchlistItem => ({
      ...entry, order: next, pending: true, updatedAt: Math.max(now, entry.updatedAt + 1),
    });
    if ((before !== undefined && order <= before) || (after !== undefined && order >= after)) {
      await db.watchlistItems.bulkPut(items.map((entry, i) => applyOrder(entry, i * ORDER_STEP)));
    } else {
      await db.watchlistItems.put(applyOrder(moved, order));
    }
    return true;
  });
  if (changed) notifyWatchlistChanged();
}

export async function collectWatchlistSnapshot(ownerId: string) {
  const current = await db.watchlistItems.where('ownerId').equals(ownerId).toArray();
  const versions = new Map(current.map((item) => [item.itemId, item.updatedAt]));
  const changes: SyncChange[] = current.filter((item) => item.pending).slice(0, WATCHLIST_SYNC_BATCH)
    .map(({ itemId, deleted, updatedAt, title, sourceUrl, detail, order }) => ({
      kind: 'watchlist', itemId, deleted, updatedAt,
      data: deleted ? '' : JSON.stringify({ title, sourceUrl, detail, order }),
    }));
  return { versions, changes };
}

export async function applyWatchlistRows(
  ownerId: string, rows: SyncRow[], snapshot: Awaited<ReturnType<typeof collectWatchlistSnapshot>>,
) {
  const sent = new Map(snapshot.changes.map((change) => [change.itemId, change.updatedAt]));
  const remote = new Map<string, WatchlistItem>();
  for (const row of rows) {
    if (row.kind !== 'watchlist') continue;
    const target = parseWatchlistItemId(row.itemId);
    const details = row.deleted ? { title: '', order: 0 } : parseWatchlistDetails(row.data);
    if (!target || !details) continue;
    remote.set(row.itemId, {
      ...target, ...details, ownerId, key: watchlistKey(ownerId, row.itemId),
      itemId: row.itemId, updatedAt: row.updatedAt, deleted: row.deleted, pending: false,
    });
  }
  await db.transaction('rw', db.watchlistItems, async () => {
    const current = await db.watchlistItems.where('ownerId').equals(ownerId).toArray();
    const expiredKeys: string[] = [];
    for (const item of current) {
      const incoming = remote.get(item.itemId);
      if (item.updatedAt !== snapshot.versions.get(item.itemId) ||
          (item.pending && sent.get(item.itemId) !== item.updatedAt) ||
          (incoming && incoming.updatedAt < item.updatedAt)) {
        remote.delete(item.itemId);
      } else if (!incoming) {
        expiredKeys.push(item.key);
      }
    }
    await db.watchlistItems.bulkPut([...remote.values()]);
    await db.watchlistItems.bulkDelete(expiredKeys);
  });
}
