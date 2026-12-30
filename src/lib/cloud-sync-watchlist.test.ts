import Dexie from 'dexie';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from './client-api';
import { __resetCloudSyncForTests, setSyncIdentity, startCloudSyncWatchers, syncNow, useSyncStore } from './cloud-sync';
import { db } from './db';
import * as bookmarks from './watch-bookmark-store';
import * as watchlist from './watchlist-store';
import type { WatchlistItem } from './watchlist';

vi.mock('./store', () => ({
  useAppStore: {
    getState: () => ({ customAPIs: [], selectedKeys: [], subscriptions: [], liveSubscriptions: [], liveFavorites: [] }),
    persist: { hasHydrated: () => false, onFinishHydration: () => {} },
  },
}));

afterEach(() => {
  __resetCloudSyncForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('queues another push when the user adds a watchlist item while remote rows are being applied', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', new EventTarget());
  const progress = { reverse: () => ({ limit: () => ({ toArray: async () => [] }) }) };
  vi.spyOn(db.progress, 'orderBy').mockReturnValue(progress as unknown as ReturnType<typeof db.progress.orderBy>);
  for (const table of [db.history, db.favorites, db.searchHistory, db.syncTombstones, db.progress]) {
    vi.spyOn(table, 'toArray').mockResolvedValue([]);
  }

  const owner = 'test-owner';
  const outbox: WatchlistItem[] = [];
  const rows = { equals: () => ({ toArray: async () => [...outbox] }) };
  vi.spyOn(db.watchlistItems, 'where').mockReturnValue(rows as unknown as ReturnType<typeof db.watchlistItems.where>);
  vi.spyOn(db.watchlistItems, 'get').mockResolvedValue(undefined);
  vi.spyOn(db.watchlistItems, 'put').mockImplementation((item) => {
    if (!item.key) throw new Error('Watchlist item must have a key');
    outbox.push(item as WatchlistItem);
    return Dexie.Promise.resolve(item.key);
  });
  vi.spyOn(db, 'transaction').mockImplementation((...args: unknown[]) => {
    const work = args.at(-1) as () => Promise<unknown>;
    return Dexie.Promise.resolve(work());
  });
  vi.spyOn(bookmarks, 'collectBookmarkSnapshot').mockResolvedValue({ changes: [], versions: new Map() });
  vi.spyOn(bookmarks, 'applyBookmarkRows').mockResolvedValue();
  vi.spyOn(watchlist, 'applyWatchlistRows').mockResolvedValue().mockImplementationOnce(async () => {
    await watchlist.addToWatchlist(owner, { sourceKey: 'fixture', vodId: 'movie', title: 'Movie' });
  });
  const push = vi.spyOn(api, 'syncPush').mockResolvedValue({
    success: true, rows: [], bookmarkSync: true, watchlistSync: true,
  });

  startCloudSyncWatchers();
  setSyncIdentity({ userId: owner, role: 'user' });
  const success = await syncNow();
  expect(success, useSyncStore.getState().error ?? undefined).toBe(true);
  expect(outbox).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(8000);
  expect(push).toHaveBeenCalledTimes(2);
  expect(push.mock.calls[1][0]).toContainEqual(expect.objectContaining({
    kind: 'watchlist', itemId: '["fixture","movie"]',
  }));
});
