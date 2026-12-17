import { NextResponse } from 'next/server';
import {
  OAUTH_STATE_COOKIE,
  buildAuthorizeUrl,
  isOAuthProvider,
  oauthCallbackUrl,
  oauthProviderConfigured,
  signOAuthState,
  type OAuthMode,
} from '@/lib/oauth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function secureCookie(req: Request): boolean {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  return (req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ?? 'http') === 'https';
}

/**
 * 发起第三方登录：GET /api/auth/oauth/start?provider=qq|wechat&mode=login|qr
 * - 平台凭据未配置时不跳转，回到首页并带上可读原因；
 * - 生成签名 state 写入 httpOnly cookie，回调时校验，防 CSRF。
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const providerParam = url.searchParams.get('provider');
  const modeParam = url.searchParams.get('mode');
  const mode: OAuthMode = modeParam === 'qr' ? 'qr' : 'login';
  const home = new URL('/', req.url);

  if (!isOAuthProvider(providerParam)) {
    home.searchParams.set('oauth_error', '不支持的登录方式');
    return NextResponse.redirect(home);
  }
  if (!oauthProviderConfigured(providerParam)) {
    home.searchParams.set(
      'oauth_error',
      providerParam === 'wechat'
        ? '微信登录未开通：需配置 WECHAT_APP_ID / WECHAT_APP_SECRET'
        : 'QQ 登录未开通：需配置 QQ_APP_ID / QQ_APP_KEY'
    );
    return NextResponse.redirect(home);
  }

  const state = signOAuthState(providerParam, mode);
  const res = NextResponse.redirect(buildAuthorizeUrl(providerParam, mode, oauthCallbackUrl(req), state));
  res.cookies.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookie(req),
    maxAge: 10 * 60,
    path: '/api/auth/oauth',
  });
  return res;
}
