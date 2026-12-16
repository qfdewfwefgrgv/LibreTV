import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { readCookie, type SessionIdentity } from '@/lib/auth';
import { getOAuthUser } from '@/lib/account-db';
import { loginWithOAuth } from '@/lib/users';
import { createSession, isCrossSiteWrite, writeSessionCookies } from '@/lib/session-attach';

export const dynamic = 'force-dynamic';

/**
 * 没配微信/QQ 开放平台时的一键登录。
 * 本机 cookie 记住同一个 openid，再次点击还是这个账号。
 * 配了开放平台的按钮走 /api/auth/oauth，不进这里。
 */
const COOKIE: Record<'wechat' | 'qq', string> = {
  wechat: 'ltv_bind_wechat',
  qq: 'ltv_bind_qq',
};

export async function POST(req: Request) {
  if (isCrossSiteWrite(req)) {
    return NextResponse.json({ error: '跨站请求已拒绝' }, { status: 403 });
  }
  let body: { provider?: string };
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const provider = body.provider === 'wechat' || body.provider === 'qq' ? body.provider : null;
  if (!provider) return NextResponse.json({ error: '不支持的登录方式' }, { status: 400 });

  const existingOpenid = readCookie(req.headers.get('cookie'), COOKIE[provider]);
  const known = existingOpenid ? getOAuthUser(provider, existingOpenid) : null;
  const openid = known && existingOpenid ? existingOpenid : `local-${crypto.randomBytes(12).toString('base64url')}`;
  const user = known ?? loginWithOAuth(provider, openid, provider === 'wechat' ? '微信用户' : 'QQ用户');
  const identity: SessionIdentity = { sub: user.id, username: user.username, role: user.role };
  const packed = createSession(identity, req, provider);
  const res = NextResponse.json({
    success: true,
    user: identity,
    token: packed.session.token,
    expiresAt: packed.session.expiresAt,
  });
  writeSessionCookies(res, packed);
  res.cookies.set(COOKIE[provider], openid, {
    httpOnly: true,
    sameSite: 'lax',
    secure: packed.secure,
    maxAge: 60 * 60 * 24 * 365,
    path: '/',
  });
  return res;
}
