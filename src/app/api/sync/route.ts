import { NextResponse } from 'next/server';
import { sessionIdentityFromRequest } from '@/lib/auth';
import { listUserSync, mergeUserSync } from '@/lib/account-db';
import { isSyncKind, type SyncChange } from '@/lib/sync-types';

export const runtime = 'nodejs';

/** 单次提交的变更上限：正常同步最多几百条，超出视为异常请求直接截断 */
const MAX_CHANGES = 2000;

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
    const itemId = String(c.itemId ?? '').trim().slice(0, 200);
    const updatedAt = Math.floor(Number(c.updatedAt));
    if (!itemId || !Number.isFinite(updatedAt) || updatedAt <= 0) continue;
    out.push({
      kind: c.kind,
      itemId,
      data: typeof c.data === 'string' ? c.data : '',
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
  const identity = sessionIdentityFromRequest(req);
  const denied = authError(identity);
  if (denied) return denied;
  let body: { changes?: unknown };
  try {
    body = (await req.json()) as { changes?: unknown };
  } catch {
    return NextResponse.json({ success: false, error: '请求格式不正确' }, { status: 400 });
  }
  try {
    const changes = validChanges(body.changes);
    const rows = mergeUserSync(identity!.sub, changes);
    return NextResponse.json({ success: true, rows });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : '同步失败' },
      { status: 500 }
    );
  }
}
