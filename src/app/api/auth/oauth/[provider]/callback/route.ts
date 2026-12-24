import { NextResponse } from 'next/server';
import { exchangeOAuthCode, OAUTH_COOKIE, oauthConfigured, oauthStateScanTicket, readOAuthState, type OAuthProvider } from '@/lib/oauth';
import { confirmScanTicket } from '@/lib/scan-ticket';
import { createSession, publicOrigin, sessionCookieDomain, writeSessionCookies } from '@/lib/session-attach';
import { readCookie } from '@/lib/auth';
import { loginWithOAuth, toIdentity } from '@/lib/users';

export const runtime = 'nodejs';

function providerOf(value: string): OAuthProvider | null {
  return value === 'wechat' || value === 'qq' ? value : null;
}

function fail(message: string) {
  const html = `<!doctype html><meta charset="utf-8"><title>登录失败</title><p>${message.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch] || ch)}</p><p><a href="/">返回首页</a></p>`;
  return new NextResponse(html, { status: 400, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

/** 微信 / QQ 扫码完成后的回调：换身份、建号或找回账号，然后回到首页 */
export async function GET(req: Request, context: { params: Promise<{ provider: string }> }) {
  const provider = providerOf((await context.params).provider);
  if (!provider) return fail('不支持的登录方式');
  if (!oauthConfigured(provider)) return fail(provider === 'wechat' ? '微信开放平台还没有配置' : 'QQ 开放平台还没有配置');
  const url = new URL(req.url);
  const code = url.searchParams.get('code') || '';
  if (!readOAuthState(url.searchParams.get('state') || '', provider, readCookie(req.headers.get('cookie'), OAUTH_COOKIE))) {
    return fail('登录已过期，请重新扫码');
  }
  if (!code) return fail('没有收到授权码，请重新扫码');
  try {
    const redirectUri = `${publicOrigin(req)}/api/auth/oauth/${provider}/callback`;
    const profile = await exchangeOAuthCode(provider, code, redirectUri);
    const user = loginWithOAuth(provider, profile.openid, profile.name);
    const identity = toIdentity(user);
    const packed = createSession(identity, req, provider);
    const scanTicket = provider === 'qq' ? oauthStateScanTicket(url.searchParams.get('state') || '') : '';
    if (scanTicket) confirmScanTicket(scanTicket, identity);
    const next = scanTicket
      ? new URL(`/login/qq-scan?ticket=${encodeURIComponent(scanTicket)}&ok=1`, publicOrigin(req))
      : new URL('/?login=ok', publicOrigin(req));
    const res = NextResponse.redirect(next);
    writeSessionCookies(res, packed);
    const domain = sessionCookieDomain(req);
    res.cookies.set(OAUTH_COOKIE, '', {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
      ...(domain ? { domain } : {}),
    });
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : '登录失败';
    return fail(message);
  }
}
