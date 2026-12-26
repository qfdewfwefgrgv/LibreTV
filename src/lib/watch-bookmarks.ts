export interface WatchBookmark {
  seconds: number;
  note: string;
}

export interface WatchBookmarkGroup {
  key: string;
  bookmarks: WatchBookmark[];
}

export interface WatchBookmarkTarget {
  sourceKey: string;
  vodId: string;
  index: number;
}

export interface WatchBookmarkItem extends WatchBookmark, WatchBookmarkTarget {
  key: string;
  episodeKey: string;
  ownerId: string;
  itemId: string;
  title: string;
  updatedAt: number;
  deleted: boolean;
  pending: boolean;
}

export const WATCH_BOOKMARK_LIMIT = 50;
export const WATCH_BOOKMARK_NOTE_LIMIT = 80;
export const WATCH_BOOKMARK_ID_LIMIT = 2048;
export const WATCH_BOOKMARK_TITLE_LIMIT = 160;

export function parseBookmarkTarget(values: unknown): WatchBookmarkTarget | null {
  if (!Array.isArray(values) || typeof values[0] !== 'string' || !values[0]
    || typeof values[1] !== 'string' || !values[1] || !Number.isSafeInteger(values[2]) || values[2] < 0) return null;
  return { sourceKey: values[0], vodId: values[1], index: values[2] };
}

export function parseLegacyBookmarkKey(key: string): (WatchBookmarkTarget & { ownerId: string }) | null {
  try {
    const values: unknown = JSON.parse(key);
    if (!Array.isArray(values) || values.length !== 4) return null;
    const [ownerId, ...parts] = values;
    const target = parseBookmarkTarget(parts);
    return typeof ownerId === 'string' && ownerId && target ? { ...target, ownerId } : null;
  } catch {
    return null;
  }
}

export function parseBookmarkItemId(itemId: string): (WatchBookmarkTarget & { seconds: number }) | null {
  if (itemId.length > WATCH_BOOKMARK_ID_LIMIT) return null;
  try {
    const values: unknown = JSON.parse(itemId);
    const target = parseBookmarkTarget(values);
    if (!target || !Array.isArray(values) || values.length !== 4
      || !Number.isSafeInteger(values[3]) || values[3] < 0 || JSON.stringify(values) !== itemId) return null;
    return { ...target, seconds: values[3] };
  } catch {
    return null;
  }
}

export function parseBookmarkDetails(data: string): { note: string; title: string } | null {
  try {
    const details = JSON.parse(data);
    if (typeof details?.note !== 'string' || typeof details?.title !== 'string') return null;
    return { note: details.note.slice(0, WATCH_BOOKMARK_NOTE_LIMIT), title: details.title.slice(0, WATCH_BOOKMARK_TITLE_LIMIT) };
  } catch {
    return null;
  }
}

export function bookmarkItemKey(ownerId: string, itemId: string): string {
  return JSON.stringify([ownerId, itemId]);
}

export function makeBookmarkItem(
  ownerId: string,
  target: WatchBookmarkTarget,
  bookmark: WatchBookmark,
  title: string,
  updatedAt: number,
  pending: boolean,
  deleted = false,
): WatchBookmarkItem {
  const { sourceKey, vodId, index } = target;
  const itemId = JSON.stringify([sourceKey, vodId, index, bookmark.seconds]);
  return {
    sourceKey, vodId, index, ...bookmark, itemId, ownerId, updatedAt, deleted, pending,
    title: title.slice(0, WATCH_BOOKMARK_TITLE_LIMIT),
    key: bookmarkItemKey(ownerId, itemId),
    episodeKey: watchBookmarkKey(ownerId, sourceKey, vodId, index),
  };
}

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
