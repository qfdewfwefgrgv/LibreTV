import { NextResponse } from 'next/server';
import {
  DEVICE_COOKIE,
  SESSION_COOKIE,
  signDeviceToken,
  signSessionFor,
  type SessionIdentity,
} from '@/lib/auth';
import {
  OAUTH_STATE_COOKIE,
  exchangeOAuthCode,
  isOAuthProvider,
  oauthCallbackUrl,
  oauthProviderConfigured,
  verifyOAuthState,
} from '@/lib/oauth';
import { ensureOAuthUser, findById, toIdentity } from '@/lib/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function secureCookie(req: Request): boolean {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  return (req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ?? 'http') === 'https';
}

function redirectWithError(req: Request, message: string): NextResponse {
  const home = new URL('/', req.url);
  home.searchParams.set('oauth_error', message);
  return NextResponse.redirect(home);
}

/**
 * 第三方登录回调：GET /api/auth/oauth/callback?provider=..&code=..&state=..
 * 校验 state → code 换 token → 取身份 → 建号/找回 → 签发本站会话 → 回首页。
 * 任何失败都以 ?oauth_error= 回首页，由前端弹提示，不暴露上游明细。
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const providerParam = url.searchParams.get('provider');
  const code = url.searchParams.get('code');
  const stateCookie = req.headers.get('cookie') ?? '';
  const stateValue = (() => {
    for (const part of stateCookie.split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0 && part.slice(0, eq).trim() === OAUTH_STATE_COOKIE) {
        return decodeURIComponent(part.slice(eq + 1).trim());
      }
    }
    return '';
  })();

  if (!isOAuthProvider(providerParam)) return redirectWithError(req, '第三方登录参数错误');
  if (url.searchParams.get('error')) return redirectWithError(req, '已取消第三方登录或授权被拒绝');
  if (!code) return redirectWithError(req, '第三方登录未返回授权码');

  const state = verifyOAuthState(stateValue, providerParam);
  if (!state) return redirectWithError(req, '登录状态已失效，请重新发起登录');
  if (!oauthProviderConfigured(providerParam)) return redirectWithError(req, '第三方登录未开通');

  try {
    const profile = await exchangeOAuthCode(providerParam, code, oauthCallbackUrl(req));
    const user = ensureOAuthUser(providerParam, profile.subject, profile.nickname, profile.avatar);
    const stored = findById(user.id);
    const identity: SessionIdentity = stored ? toIdentity(stored) : toIdentity(user);

    const home = new URL('/', req.url);
    home.searchParams.set('oauth', 'success');
    const res = NextResponse.redirect(home);
    const { token, expiresAt } = signSessionFor(identity);
    const device = signDeviceToken(identity);
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookie(req),
      maxAge: Math.floor((expiresAt - Date.now()) / 1000),
      path: '/',
    });
    res.cookies.set(DEVICE_COOKIE, device.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookie(req),
      maxAge: Math.floor((device.expiresAt - Date.now()) / 1000),
      path: '/',
    });
    // 一次性 state：无论成功失败都清除
    res.cookies.set(OAUTH_STATE_COOKIE, '', { httpOnly: true, maxAge: 0, path: '/api/auth/oauth' });
    return res;
  } catch (err) {
    const res = redirectWithError(req, err instanceof Error ? err.message : '第三方登录失败，请重试');
    res.cookies.set(OAUTH_STATE_COOKIE, '', { httpOnly: true, maxAge: 0, path: '/api/auth/oauth' });
    return res;
  }
}
