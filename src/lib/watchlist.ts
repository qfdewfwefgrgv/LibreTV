export interface WatchlistTarget {
  sourceKey: string;
  vodId: string;
}

export interface WatchlistDetails {
  title: string;
  sourceUrl?: string;
  detail?: string;
  order: number;
}

export interface WatchlistItem extends WatchlistTarget, WatchlistDetails {
  key: string;
  ownerId: string;
  itemId: string;
  updatedAt: number;
  pending: boolean;
  deleted: boolean;
}

export function watchlistItemId({ sourceKey, vodId }: WatchlistTarget): string {
  return JSON.stringify([sourceKey, vodId]);
}

export function parseWatchlistItemId(itemId: string): WatchlistTarget | null {
  if (itemId.length > 1200) return null;
  try {
    const parsed: unknown = JSON.parse(itemId);
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [sourceKey, vodId] = parsed;
    if (typeof sourceKey !== 'string' || !sourceKey.trim() || sourceKey.length > 512 ||
        typeof vodId !== 'string' || !vodId.trim() || vodId.length > 256) return null;
    const target = { sourceKey, vodId };
    return watchlistItemId(target) === itemId ? target : null;
  } catch { return null; }
}

function safeUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2048) return undefined;
  try {
    const url = new URL(value);
    if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) return value;
  } catch { /* site configuration may no longer be valid */ }
  return undefined;
}

export function parseWatchlistDetails(data: string): WatchlistDetails | null {
  try {
    const parsed = JSON.parse(data) as Partial<WatchlistDetails> | null;
    if (!parsed || typeof parsed.title !== 'string' || !parsed.title.trim() ||
        typeof parsed.order !== 'number' || !Number.isFinite(parsed.order) || Math.abs(parsed.order) > 1e12) return null;
    return {
      title: parsed.title.trim().slice(0, 200), sourceUrl: safeUrl(parsed.sourceUrl),
      detail: safeUrl(parsed.detail), order: parsed.order,
    };
  } catch { return null; }
}

export function compareWatchlistItems(a: WatchlistItem, b: WatchlistItem): number {
  return a.order - b.order || (a.itemId < b.itemId ? -1 : Number(a.itemId > b.itemId));
}

export function watchlistKey(ownerId: string, itemId: string): string {
  return JSON.stringify([ownerId, itemId]);
}
