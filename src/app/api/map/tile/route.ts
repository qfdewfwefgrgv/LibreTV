import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 天地图 WMTS 瓦片反向代理。
 *
 * 设计目标：tk 只存在于服务器环境变量 TIANDITU_TK，浏览器永远拿不到密钥，
 * 因此换设备 / 换浏览器打开 /map 也无需重新填写，且密钥不会出现在前端代码、
 * 网络请求或 localStorage 中。
 *
 * GET /api/map/tile?layer=img&z=18&x=123456&y=65432
 */

/** 只允许本项目用到的 4 个天地图图层，避免被当作任意 URL 代理（SSRF） */
const ALLOWED_LAYERS = new Set(['img', 'vec', 'cia', 'cva']);
const MAX_LEVEL = 18;

/**
 * 天地图在高 zoom 且某区域无影像时，不会返回 404，而是返回一张固定的
 * “此级别下，该区域无影像”提示图（实测约 4769 字节）。直接透传给 Cesium
 * 会在屏幕上铺满提示文字。这里在服务端把这种瓦片换成透明瓦片，让地球底色
 * 自然露出；客户端再按父级瓦片回退，尽量用低一级的真实影像补上。
 */
const WARNING_TILE_MIN = 4700;
const WARNING_TILE_MAX = 4900;
const TRANSPARENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/**
 * 天地图「浏览器端」类型的 key 会校验 User-Agent：服务端直连（Node 默认 UA）
 * 会返回 301012「Key 权限类型为浏览器端，请使用浏览器访问」。
 * 代理需带浏览器 UA，服务端才能合法取瓦片；tk 仍只在服务端，前端不可见。
 */
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

function bad(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

/** 阻止其他站点把本代理当成免费瓦片源盗刷（浏览器图片请求必带 Referer） */
function sameSite(req: Request): boolean {
  const host = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').toLowerCase();
  const normalize = (h: string) => h.replace(/^www\./, '').replace(/:\d+$/, '');
  const expected = normalize(host);
  if (!expected) return true;

  const candidates = [req.headers.get('referer'), req.headers.get('origin')].filter(Boolean) as string[];
  for (const raw of candidates) {
    try {
      // 允许 http(s) 页面来源；非 http(s) 来源直接忽略
      const u = new URL(raw);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      if (normalize(u.host) === expected) return true;
    } catch {
      // 解析失败不拦截，避免误伤正常请求
    }
  }
  // 没有任何 Referer/Origin（服务端直连、curl 探测）时放行
  return candidates.length === 0;
}

function intParam(value: string | null, min: number, max: number): number | null {
  if (value === null || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max) return null;
  return n;
}

export async function GET(req: Request) {
  if (!sameSite(req)) return bad('跨域调用被拒绝', 403);

  const url = new URL(req.url);
  const layer = url.searchParams.get('layer');
  if (!layer || !ALLOWED_LAYERS.has(layer)) return bad('不支持的图层', 400);

  const z = intParam(url.searchParams.get('z'), 0, MAX_LEVEL);
  if (z === null) return bad('瓦片级别无效', 400);
  const limit = 2 ** z - 1;
  const x = intParam(url.searchParams.get('x'), 0, limit);
  const y = intParam(url.searchParams.get('y'), 0, limit);
  if (x === null || y === null) return bad('瓦片坐标无效', 400);

  const tk = process.env.TIANDITU_TK?.trim();
  if (!tk) {
    return bad('服务端尚未配置 TIANDITU_TK，请在服务器环境变量中设置天地图密钥', 503);
  }

  // 按坐标分散到 8 个子域，降低单域限流概率；域名固定，不接受任何外部输入
  const sub = (x + y + z) % 8;
  const upstream =
    `https://t${sub}.tianditu.gov.cn/${layer}_w/wmts?` +
    'SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
    `&LAYER=${layer}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles` +
    `&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}` +
    `&tk=${encodeURIComponent(tk)}`;

  // 天地图偶发 502（短时限流），自动重试一次，避免地图出现空洞
  let res: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await fetch(upstream, {
        signal: AbortSignal.timeout(10_000),
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5',
        },
        cache: 'no-store',
      });
      if (res.ok || res.status < 500) break;
    } catch {
      if (attempt === 1) return bad('天地图瓦片请求失败或超时', 502);
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 300));
  }
  if (!res) return bad('天地图瓦片请求失败或超时', 502);
  if (!res.ok) return bad(`上游返回 ${res.status}`, 502);

  try {
    const body = await res.arrayBuffer();
    if (body.byteLength === 0) return bad('上游返回空瓦片', 502);

    const type = res.headers.get('content-type')?.split(';')[0] || 'image/jpeg';
    const isWarningTile =
      z >= 10 && body.byteLength >= WARNING_TILE_MIN && body.byteLength <= WARNING_TILE_MAX;
    const finalBody = isWarningTile ? TRANSPARENT_PNG : body;
    const finalType = isWarningTile ? 'image/png' : type.startsWith('image/') ? type : 'image/jpeg';

    return new Response(finalBody, {
      status: 200,
      headers: {
        'Content-Type': finalType,
        // 瓦片内容不可变，浏览器与 CDN 可长期缓存，显著降低上游配额消耗
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    // 不回显上游地址，避免泄露 tk
    return bad('天地图瓦片请求失败或超时', 502);
  }
}
