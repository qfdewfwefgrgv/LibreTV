import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

/**
 * 第三方 QQ 中转回调（qq.wch666.com）已下线：
 * 该入口缺少官方 OAuth state 校验且依赖外部中转服务，存在绕过官方鉴权与 CSRF 风险。
 * 请统一使用官方 QQ 互联入口 /api/auth/oauth/qq。
 */
export async function GET(_req: Request) {
  const html =
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>入口已停用</title>' +
    '<body style="font:16px/1.6 system-ui,sans-serif;padding:24px;max-width:28rem;margin:auto">' +
    '<h1 style="font-size:1.15rem">第三方 QQ 中转登录已停用</h1>' +
    '<p>为保障账号安全，本站仅支持官方 QQ 互联授权登录。</p>' +
    '<p><a href="/">返回首页</a></p></body></html>';
  return new NextResponse(html, {
    status: 410,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}
