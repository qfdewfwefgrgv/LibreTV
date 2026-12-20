import { NextResponse } from 'next/server';
import { DEVICE_COOKIE, SESSION_COOKIE, readCookie, signDeviceToken, signSessionFor } from '@/lib/auth';
import {
  QQ_STATE_COOKIE,
  exchangeQQUser,
  getQQConfig,
  siteOriginFromRequest,
  verifyOAuthState,
} from '@/lib/qq-oauth';
import { ensureQQUser, toIdentity } from '@/lib/users';

export const runtime = 'nodejs';

function secureCookie(req: Request): boolean {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  return (req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ?? 'http') === 'https';
}

/** 登录失败时回首页并带错误标记 */
function redirectTo(origin: string, marker: string): NextResponse {
  return NextResponse.redirect(`${origin}/?qq_login=${encodeURIComponent(marker)}`);
}

/**
 * GET /api/auth/qq/callback：QQ 授权回调。
 * code → access_token → openid →（昵称）→ 自动建号/绑定 → 签发会话 → 回首页。
 */
export async function GET(req: Request) {
  const origin = siteOriginFromRequest(req);
  const config = getQQConfig();
  if (!config) return redirectTo(origin, 'not_configured');

  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');

  if (url.searchParams.get('error')) return redirectTo(origin, 'cancelled');

  const cookieState = readCookie(req.headers.get('cookie'), QQ_STATE_COOKIE);
  if (!code || !state || !cookieState || state !== cookieState || !verifyOAuthState(state)) {
    return redirectTo(origin, 'state_error');
  }

  try {
    const { openid, nickname } = await exchangeQQUser(config, code, `${origin}/api/auth/qq/callback`);
    const user = ensureQQUser(openid, nickname);
    const identity = toIdentity(user);

    const session = signSessionFor(identity);
    const device = signDeviceToken(identity);
    const res = NextResponse.redirect(`${origin}/?qq_login=success`);
    res.cookies.set(SESSION_COOKIE, session.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookie(req),
      maxAge: Math.floor((session.expiresAt - Date.now()) / 1000),
      path: '/',
    });
    res.cookies.set(DEVICE_COOKIE, device.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookie(req),
      maxAge: Math.floor((device.expiresAt - Date.now()) / 1000),
      path: '/',
    });
    res.cookies.set(QQ_STATE_COOKIE, '', { httpOnly: true, maxAge: 0, path: '/' });
    return res;
  } catch {
    return redirectTo(origin, 'exchange_failed');
  }
}
