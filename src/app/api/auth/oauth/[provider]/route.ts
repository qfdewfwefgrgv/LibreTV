import { NextResponse } from 'next/server';
import { oauthConfigured, oauthStartUrl, signOAuthState, type OAuthProvider } from '@/lib/oauth';
import { publicOrigin } from '@/lib/session-attach';

export const runtime = 'nodejs';

function providerOf(value: string): OAuthProvider | null {
  return value === 'wechat' || value === 'qq' ? value : null;
}

/** 已配置开放平台时，跳到微信或 QQ 的官方扫码页 */
export async function GET(req: Request, context: { params: Promise<{ provider: string }> }) {
  const provider = providerOf((await context.params).provider);
  if (!provider) return NextResponse.json({ success: false, error: '不支持的登录方式' }, { status: 404 });
  if (!oauthConfigured(provider)) {
    const name = provider === 'wechat' ? '微信' : 'QQ';
    return NextResponse.json({ success: false, error: `${name}开放平台还没有配置` }, { status: 400 });
  }
  const redirectUri = `${publicOrigin(req)}/api/auth/oauth/${provider}/callback`;
  return NextResponse.redirect(oauthStartUrl(provider, redirectUri, signOAuthState(provider)));
}
