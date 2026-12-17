import { NextResponse } from 'next/server';
import { accountCounts, listRecentVisits, visitStats } from '@/lib/account-db';
import { sessionIdentityFromRequest } from '@/lib/auth';
import { platformInfo } from '@/lib/platform-info';
import { findById, listUsers } from '@/lib/users';

export const runtime = 'nodejs';

/** 平台信息和最近访客。以数据库里的角色为准，访客和普通用户一律拒绝。 */
export async function GET(req: Request) {
  const identity = sessionIdentityFromRequest(req);
  if (!identity) {
    return NextResponse.json({ success: false, error: '请先登录' }, { status: 401 });
  }
  const stored = identity.role === 'guest' ? null : findById(identity.sub);
  const role = stored?.role;
  if (role !== 'admin' && role !== 'developer') {
    return NextResponse.json({ success: false, error: '没有管理权限' }, { status: 403 });
  }

  const counts = accountCounts();
  const recent = listUsers()
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 8)
    .map((u) => ({
      username: u.username,
      role: u.role,
      email: u.email,
      phone: u.phone,
      createdAt: u.createdAt,
    }));

  return NextResponse.json({
    success: true,
    visitors: listRecentVisits(30),
    stats: visitStats(),
    platform: platformInfo(),
    accounts: { ...counts, recent },
  });
}
