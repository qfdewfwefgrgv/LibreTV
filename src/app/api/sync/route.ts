import { NextResponse } from 'next/server';
import { sessionIdentityFromRequest } from '@/lib/auth';
import { isCrossSiteWrite } from '@/lib/session-attach';
import { listUserSync, mergeUserSync } from '@/lib/account-db';
import { isSyncKind, type SyncChange } from '@/lib/sync-types';
import { parseBookmarkDetails, parseBookmarkItemId } from '@/lib/watch-bookmarks';
import { parseWatchlistDetails, parseWatchlistItemId } from '@/lib/watchlist';

export const runtime = 'nodejs';

/** 单次提交的变更上限：正常同步最多几百条，超出视为异常请求直接截断 */
const MAX_CHANGES = 2000;
/** 单次同步请求体上限（2MB），防止超大载荷撑爆 SQLite/磁盘 */
const MAX_BODY_BYTES = 2 * 1024 * 1024;
/** 单条同步记录 data 字段上限（64KB） */
const MAX_ITEM_DATA_CHARS = 64 * 1024;

function authError(identity: ReturnType<typeof sessionIdentityFromRequest>): NextResponse | null {
  if (!identity) return NextResponse.json({ success: false, error: '请先登录' }, { status: 401 });
  // 访客是共享身份（sub 固定为 guest），没有独立账号行，不能参与云同步，否则会把不同访客的数据混在一起
  if (identity.role === 'guest') {
    return NextResponse.json({ success: false, error: '访客身份不支持云同步，请登录账号' }, { status: 403 });
  }
  return null;
}

function validChanges(raw: unknown): SyncChange[] {
  if (!Array.isArray(raw)) return [];
  const out: SyncChange[] = [];
  for (const item of raw.slice(0, MAX_CHANGES)) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    if (!isSyncKind(c.kind)) continue;
    const accountScoped = c.kind === 'bookmark' || c.kind === 'watchlist';
    const itemId = accountScoped ? (typeof c.itemId === 'string' ? c.itemId : '') : String(c.itemId ?? '').trim().slice(0, 200);
    const updatedAt = Math.floor(Number(c.updatedAt));
    if (!itemId || !Number.isFinite(updatedAt) || updatedAt <= 0) continue;
    let data = typeof c.data === 'string' ? c.data : '';
    if (data.length > MAX_ITEM_DATA_CHARS) continue;
    if (c.kind === 'bookmark') {
      if (!parseBookmarkItemId(itemId)) continue;
      const details = c.deleted ? null : parseBookmarkDetails(data);
      if (!c.deleted && !details) continue;
      data = details ? JSON.stringify(details) : '';
    } else if (c.kind === 'watchlist') {
      if (!parseWatchlistItemId(itemId)) continue;
      const details = c.deleted ? null : parseWatchlistDetails(data);
      if (!c.deleted && !details) continue;
      data = details ? JSON.stringify(details) : '';
    }
    out.push({
      kind: c.kind,
      itemId,
      data,
      updatedAt,
      deleted: Boolean(c.deleted),
    });
  }
  return out;
}

/** GET：拉取当前账号的全部同步行（含墓碑） */
export async function GET(req: Request) {
  const identity = sessionIdentityFromRequest(req);
  const denied = authError(identity);
  if (denied) return denied;
  try {
    return NextResponse.json({ success: true, rows: listUserSync(identity!.sub) });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : '读取同步数据失败' },
      { status: 500 }
    );
  }
}

/** POST：提交本地变更（全量快照），服务端 LWW 合并后返回合并结果 */
export async function POST(req: Request) {
  if (isCrossSiteWrite(req)) {
    return NextResponse.json({ success: false, error: '拒绝跨站请求' }, { status: 403 });
  }
  const identity = sessionIdentityFromRequest(req);
  const denied = authError(identity);
  if (denied) return denied;
  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return NextResponse.json({ success: false, error: '读取请求失败' }, { status: 400 });
  }
  if (Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
    return NextResponse.json({ success: false, error: '同步数据过大，单次提交上限 2MB' }, { status: 413 });
  }
  let body: { changes?: unknown; userId?: unknown };
  try {
    body = JSON.parse(rawText) as typeof body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid body');
  } catch {
    return NextResponse.json({ success: false, error: '请求格式不正确' }, { status: 400 });
  }
  if (body.userId !== undefined && body.userId !== identity!.sub) {
    return NextResponse.json({ success: false, error: '登录账号已切换，请重新同步' }, { status: 409 });
  }
  try {
    const changes = validChanges(body.changes);
    if (body.userId === undefined && changes.some((change) => change.kind === 'bookmark')) {
      return NextResponse.json({ success: false, error: '书签同步需要当前账号标识' }, { status: 400 });
    }
    if (body.userId === undefined && changes.some((change) => change.kind === 'watchlist')) {
      return NextResponse.json({ success: false, error: '稍后再看同步需要当前账号标识' }, { status: 400 });
    }
    const rows = mergeUserSync(identity!.sub, changes);
    return NextResponse.json({ success: true, rows, bookmarkSync: true, watchlistSync: true });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : '同步失败' },
      { status: 500 }
    );
  }
}
