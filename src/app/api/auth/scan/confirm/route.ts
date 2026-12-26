import { NextResponse } from 'next/server';
import { sessionIdentityFromRequest } from '@/lib/auth';
import { confirmScanTicket } from '@/lib/scan-ticket';
import { isCrossSiteWrite } from '@/lib/session-attach';
import { findById, toIdentity } from '@/lib/users';

export const runtime = 'nodejs';

/** 手机确认：把当前登录身份交给电脑端那张二维码 */
export async function POST(req: Request) {
  if (isCrossSiteWrite(req)) {
    return NextResponse.json({ success: false, error: '拒绝跨站请求' }, { status: 403 });
  }
  let body: { ticket?: string } = {};
  try {
    body = (await req.json()) as { ticket?: string };
  } catch {
    return NextResponse.json({ success: false, error: '请求格式错误' }, { status: 400 });
  }
  const session = sessionIdentityFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: '请先在手机上登录，再确认' }, { status: 401 });
  }
  const identity = session.role === 'guest' ? session : (() => {
    const stored = findById(session.sub);
    return stored ? toIdentity(stored) : null;
  })();
  if (!identity) return NextResponse.json({ success: false, error: '账号不存在或已删除' }, { status: 401 });
  if (identity.role === 'admin' || identity.role === 'developer') {
    return NextResponse.json(
      { success: false, error: '管理员账号不支持扫码登录，请直接在目标设备使用「管理员登录」入口' },
      { status: 403 }
    );
  }
  if (!confirmScanTicket(body.ticket, identity)) {
    return NextResponse.json({ success: false, error: '二维码已过期，请在电脑上重新打开扫码登录' }, { status: 400 });
  }
  return NextResponse.json({ success: true, user: identity });
}
