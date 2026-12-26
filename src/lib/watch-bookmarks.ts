export interface WatchBookmark {
  seconds: number;
  note: string;
}

export interface WatchBookmarkGroup {
  key: string;
  bookmarks: WatchBookmark[];
}

export const WATCH_BOOKMARK_LIMIT = 50;
export const WATCH_BOOKMARK_NOTE_LIMIT = 80;

export function watchBookmarkKey(accountId: string, sourceKey: string, vodId: string, index: number): string {
  return JSON.stringify([accountId, sourceKey, vodId, index]);
}

export function upsertWatchBookmark(
  bookmarks: WatchBookmark[],
  position: number,
  note: string,
): WatchBookmark[] | null {
  if (!Number.isFinite(position) || position < 0) return null;
  const seconds = Math.floor(position);
  const existing = bookmarks.find((bookmark) => bookmark.seconds === seconds);
  if (!existing && bookmarks.length >= WATCH_BOOKMARK_LIMIT) return null;
  const next = { seconds, note: note.trim().slice(0, WATCH_BOOKMARK_NOTE_LIMIT) || existing?.note || '' };
  return [...bookmarks.filter((bookmark) => bookmark.seconds !== seconds), next]
    .sort((a, b) => a.seconds - b.seconds);
}
