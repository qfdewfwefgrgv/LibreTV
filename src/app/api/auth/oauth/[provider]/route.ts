import { NextResponse } from 'next/server';
import { OAUTH_COOKIE, oauthConfigured, oauthStartUrl, oauthStateNonce, readOAuthClient, signOAuthState, type OAuthProvider } from '@/lib/oauth';
import { readScanTicket } from '@/lib/scan-ticket';
import { publicOrigin, sessionCookieDomain } from '@/lib/session-attach';

function withOAuthCookie(res: NextResponse, state: string, req: Request) {
  const nonce = oauthStateNonce(state);
  if (!nonce) return res;
  const secure = (req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ?? 'http') === 'https';
  const domain = sessionCookieDomain(req);
  res.cookies.set(OAUTH_COOKIE, nonce, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: 600,
    ...(domain ? { domain } : {}),
  });
  return res;
}

export const runtime = 'nodejs';

function providerOf(value: string): OAuthProvider | null {
  return value === 'wechat' || value === 'qq' ? value : null;
}

function escapeAttr(value: string) {
  return value.replace(/[&"<>]/g, (ch) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[ch] || ch);
}

function page(title: string, body: string) {
  return new NextResponse(
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font:16px/1.6 system-ui,sans-serif;padding:24px;max-width:28rem;margin:auto"><h1 style="font-size:1.15rem">${title}</h1>${body}<p><a href="/">返回首页</a></p></body></html>`,
    { status: 400, headers: { 'content-type': 'text/html; charset=utf-8' } }
  );
}

/** 跳到微信或 QQ 的官方授权页。没配开放平台时不创建登录会话。 */
export async function GET(req: Request, context: { params: Promise<{ provider: string }> }) {
  const provider = providerOf((await context.params).provider);
  if (!provider) return NextResponse.json({ success: false, error: '不支持的登录方式' }, { status: 404 });
  const client = readOAuthClient(req);
  const qr = provider === 'qq' && new URL(req.url).searchParams.get('mode') === 'qr';
  if (!oauthConfigured(provider)) {
    const name = provider === 'wechat' ? '微信' : 'QQ';
    const keys = provider === 'wechat' ? 'WECHAT_APP_ID 和 WECHAT_APP_SECRET' : 'QQ_APP_ID 和 QQ_APP_KEY';
    return page(
      `还不能${name}授权`,
      `<p>${name}开放平台还没有配置，所以不会直接登录。</p><p>在服务器的 .env 里填写 ${keys}，把回调地址登记到开放平台，然后重启服务。</p>`
    );
  }
  const redirectUri = `${publicOrigin(req)}/api/auth/oauth/${provider}/callback`;
  const scanTicket = provider === 'qq' ? new URL(req.url).searchParams.get('scanTicket') || '' : '';
  if (scanTicket && readScanTicket(scanTicket)?.provider !== 'qq') {
    return page('二维码已过期', '<p>请回到原来的页面重新打开 QQ 扫码登录。</p>');
  }
  const state = signOAuthState(provider, scanTicket);
  if (provider === 'wechat' && client.mobile && !client.inWechat) {
    const inside = oauthStartUrl(provider, redirectUri, state, { mobile: true, inWechat: true, inApp: false });
    return withOAuthCookie(
      new NextResponse(
        `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>请用微信打开</title><body style="font:16px/1.6 system-ui,sans-serif;padding:24px;max-width:28rem;margin:auto"><h1 style="font-size:1.15rem">请用微信打开后再授权</h1><p>普通浏览器不能代替微信确认账号。请用微信打开本站，再点「微信授权登录」，就会用当前登录的微信授权。</p><p>如果这个页面本身就是在微信里打开的，<a href="${escapeAttr(inside)}">点这里继续授权</a>。</p><p><a href="/">返回首页</a></p></body></html>`,
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
      ),
      state,
      req
    );
  }
  const startClient = scanTicket ? { ...client, qr: false, mobile: true } : { ...client, qr };
  return withOAuthCookie(NextResponse.redirect(oauthStartUrl(provider, redirectUri, state, startClient)), state, req);
}
