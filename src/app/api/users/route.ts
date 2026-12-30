import { NextResponse } from 'next/server';
import { sessionIdentityFromRequest } from '@/lib/auth';
import { ensureAdmin, ensureDeveloper, findById, listUsers } from '@/lib/users';

export const runtime = 'nodejs';

/** GET：用户列表（仅管理员/开发者可见，严格以数据库中的最新角色为准）。兼容 Cookie 与 Authorization: Bearer */
export async function GET(req: Request) {
  const identity = sessionIdentityFromRequest(req);
  if (!identity) return NextResponse.json({ success: false, error: '请先登录' }, { status: 401 });

  ensureDeveloper();
  ensureAdmin();
  const stored = identity.role === 'guest' ? null : findById(identity.sub);
  if (!stored || (stored.role !== 'admin' && stored.role !== 'developer')) {
    return NextResponse.json({ success: false, error: '没有管理权限' }, { status: 403 });
  }

  const users = listUsers();
  const me = users.find((u) => u.id === stored.id) ?? null;
  return NextResponse.json({ success: true, users, me });
}
