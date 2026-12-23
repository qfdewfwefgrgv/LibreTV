import { NextResponse } from 'next/server';
import { sessionIdentityFromRequest } from '@/lib/auth';
import { isCrossSiteWrite } from '@/lib/session-attach';
import { ensureAdmin, ensureDeveloper, findById, setUserRole } from '@/lib/users';

export const runtime = 'nodejs';

/** PATCH：设置用户角色（developer 可改任意非开发者；admin 可把普通用户设为管理员）。严格以数据库中的最新角色为准 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (isCrossSiteWrite(req)) {
    return NextResponse.json({ success: false, error: '拒绝跨站请求' }, { status: 403 });
  }
  const identity = sessionIdentityFromRequest(req);
  if (!identity) return NextResponse.json({ success: false, error: '请先登录' }, { status: 401 });

  ensureDeveloper();
  ensureAdmin();
  const operator = identity.role === 'guest' ? null : findById(identity.sub);
  if (!operator || (operator.role !== 'admin' && operator.role !== 'developer')) {
    return NextResponse.json({ success: false, error: '没有管理权限' }, { status: 403 });
  }

  const { id } = await ctx.params;
  let role: 'user' | 'admin' = 'user';
  try {
    const body = (await req.json()) as { role?: string };
    if (body.role === 'admin' || body.role === 'user') role = body.role;
    else return NextResponse.json({ success: false, error: '角色只能是 user 或 admin' }, { status: 400 });
  } catch {
    return NextResponse.json({ success: false, error: '请求格式错误' }, { status: 400 });
  }

  const result = setUserRole(id, role, operator);
  if (result.error) {
    return NextResponse.json({ success: false, error: result.error }, { status: result.status ?? 400 });
  }
  return NextResponse.json({ success: true, user: result.user });
}
