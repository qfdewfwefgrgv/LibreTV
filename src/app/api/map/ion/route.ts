import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 可选的 Cesium ion 默认 token 注入（仅当服务端配置了 CESIUM_ION_TOKEN 时生效）。
 *
 * Cesium ion token 本身是设计给浏览器使用的公开 token，需在 ion 后台用
 * Allowed URLs 限定域名（如 http://localhost:8080）。配置后本地预览无需手动粘贴，
 * 前端仍以掩码显示、不会写入代码或 localStorage；未配置时回退到浏览器 localStorage。
 */
function sameSite(req: Request): boolean {
  const host = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').toLowerCase();
  const normalize = (h: string) => h.replace(/^www\./, '').replace(/:\d+$/, '');
  const expected = normalize(host);
  if (!expected) return true;

  const candidates = [req.headers.get('referer'), req.headers.get('origin')].filter(Boolean) as string[];
  for (const raw of candidates) {
    try {
      const u = new URL(raw);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      if (normalize(u.host) === expected) return true;
    } catch {
      // 解析失败不拦截
    }
  }
  return false;
}

export async function GET(req: Request) {
  const token = process.env.CESIUM_ION_TOKEN?.trim();
  if (!token || !sameSite(req)) {
    return NextResponse.json(
      { token: '' },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return NextResponse.json(
    { token },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
