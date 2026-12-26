import { describe, expect, it } from 'vitest';
import { parseBookmarkItemId, parseLegacyBookmarkKey, upsertWatchBookmark, WATCH_BOOKMARK_LIMIT, WATCH_BOOKMARK_NOTE_LIMIT, watchBookmarkKey } from './watch-bookmarks';

describe('watch bookmarks', () => {
  it('isolates accounts, sources and episodes, including IDs with separators', () => {
    const key = watchBookmarkKey('one', 'a:b', 'c', 0);
    expect(key).not.toBe(watchBookmarkKey('two', 'a:b', 'c', 0));
    expect(key).not.toBe(watchBookmarkKey('one', 'a', 'b:c', 0));
    expect(key).not.toBe(watchBookmarkKey('one', 'a:b', 'c', 1));
  });

  it('retains the owner when migrating local keys and validates sync item identities', () => {
    const key = watchBookmarkKey('owner', 'source:1', 'vod:2', 3);
    const target = { sourceKey: 'source:1', vodId: 'vod:2', index: 3 };
    expect(parseLegacyBookmarkKey(key)).toEqual({ ownerId: 'owner', ...target });
    expect(parseLegacyBookmarkKey('broken index')).toBeNull();
    expect(parseBookmarkItemId('["source:1","vod:2",3,0]')).toEqual({ ...target, seconds: 0 });
    expect(parseBookmarkItemId('["source:1","vod:2",3,-1]')).toBeNull();
    expect(parseBookmarkItemId('["source:1", "vod:2",3,0]')).toBeNull();
  });

  it('sorts bookmarks and preserves an existing note when saving the same second without one', () => {
    const bookmarks = [{ seconds: 30, note: '片尾' }];
    const next = upsertWatchBookmark(bookmarks, 1.8, '  开场  ');
    expect(next).toEqual([{ seconds: 1, note: '开场' }, ...bookmarks]);
    expect(upsertWatchBookmark(next!, 1.9, '')).toEqual(next);
    expect(upsertWatchBookmark(next!, 1, '新备注')?.[0]).toEqual({ seconds: 1, note: '新备注' });
  });

  it('bounds the number and length of bookmarks while allowing edits at capacity', () => {
    const full = Array.from({ length: WATCH_BOOKMARK_LIMIT }, (_, seconds) => ({ seconds, note: '' }));
    expect(upsertWatchBookmark(full, WATCH_BOOKMARK_LIMIT, '')).toBeNull();
    const edited = upsertWatchBookmark(full, 0, '字'.repeat(WATCH_BOOKMARK_NOTE_LIMIT + 10));
    expect(edited).toHaveLength(WATCH_BOOKMARK_LIMIT);
    expect(edited?.[0].note).toHaveLength(WATCH_BOOKMARK_NOTE_LIMIT);
  });

  it('accepts the beginning of the video and rejects invalid playback positions', () => {
    expect(upsertWatchBookmark([], 0, '')).toEqual([{ seconds: 0, note: '' }]);
    for (const invalid of [-1, NaN, Infinity]) {
      expect(upsertWatchBookmark([], invalid, '')).toBeNull();
    }
  });
});
