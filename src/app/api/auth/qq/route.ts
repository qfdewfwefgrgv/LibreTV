import { NextResponse } from 'next/server';
import { isPasswordConfigured } from '@/lib/auth';
import {
  QQ_STATE_COOKIE,
  buildAuthorizeUrl,
  createOAuthState,
  getQQConfig,
  siteOriginFromRequest,
} from '@/lib/qq-oauth';

export const runtime = 'nodejs';

function secureCookie(req: Request): boolean {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  return (req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ?? 'http') === 'https';
}

/**
 * GET /api/auth/qq：跳转 QQ 互联授权页。
 * 未配置 QQ_APP_ID / QQ_APP_KEY 时直接 JSON 报错（前端按钮会先判能力开关，一般到不了这里）。
 */
export async function GET(req: Request) {
  const config = getQQConfig();
  if (!config) {
    return NextResponse.json(
      { success: false, error: 'QQ 登录未开通：服务器需配置 QQ_APP_ID / QQ_APP_KEY（QQ 互联平台凭据）' },
      { status: 400 }
    );
  }
  if (!isPasswordConfigured()) {
    return NextResponse.json({ success: false, error: '服务器未设置 PASSWORD 环境变量' }, { status: 503 });
  }

  const redirectUri = `${siteOriginFromRequest(req)}/api/auth/qq/callback`;
  const { state, expiresAt } = createOAuthState();

  const res = NextResponse.redirect(buildAuthorizeUrl(config, redirectUri, state));
  res.cookies.set(QQ_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookie(req),
    maxAge: Math.max(1, Math.floor((expiresAt - Date.now()) / 1000)),
    path: '/',
  });
  return res;
}
