import sharp from 'sharp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 近期全球卫星影像统一代理。
 *
 * - 中国及周边（含台湾、南海诸岛）：只走天地图 img 图层，遵守境内底图合规要求。
 * - 其他区域：EOX Sentinel-2 cloudless 年度无云镶嵌（10m，默认 2025 年，
 *   © EOX IT Services GmbH，CC BY-NC-SA 4.0 非商业授权）。
 *   EOX 无数据瓦片自动回退天地图，避免空洞。
 *
 * 浏览器只请求本站 /api/map/recent-tile，天地图 tk 与上游来源都不暴露给前端。
 */

const ALLOWED_YEARS = new Set(['2023', '2024', '2025']);
const MAX_LEVEL = 18;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const WARNING_TILE_MIN = 4700;
const WARNING_TILE_MAX = 4900;
const TRANSPARENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/** 中国及周边的保守外包框（覆盖大陆、台湾、海南、南海诸岛） */
const CN_BOX = { west: 73, east: 135, south: 3, north: 54 };

function tileBounds(x: number, y: number, z: number) {
  const n = 2 ** z;
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const lat = (ty: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI;
  return { west, east, north: lat(y), south: lat(y + 1) };
}

function intersectsChina(x: number, y: number, z: number) {
  const b = tileBounds(x, y, z);
  return b.east >= CN_BOX.west && b.west <= CN_BOX.east && b.north >= CN_BOX.south && b.south <= CN_BOX.north;
}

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

function imageResponse(body: ArrayBuffer, contentType: string, maxAge: number) {
  const type = contentType.split(';')[0] || 'image/jpeg';
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': type.startsWith('image/') ? type : 'image/jpeg',
      'Cache-Control': `public, max-age=${maxAge}, stale-while-revalidate=604800`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function emptyTile() {
  return new Response(TRANSPARENT_PNG, {
    status: 200,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
  });
}

async function fetchUpstream(url: string): Promise<{ body: ArrayBuffer; type: string } | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5',
      },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const body = await res.arrayBuffer();
    if (body.byteLength === 0) return null;
    return { body, type: res.headers.get('content-type') || 'image/jpeg' };
  } catch {
    return null;
  }
}

/** 天地图兜底：把“无影像”提示图替换为透明瓦片 */
async function tiandituFallback(z: number, x: number, y: number) {
  const tk = process.env.TIANDITU_TK?.trim();
  if (!tk) return emptyTile();
  const url = `https://t0.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&tk=${encodeURIComponent(tk)}`;
  const up = await fetchUpstream(url);
  if (!up) return emptyTile();
  if (z >= 10 && up.body.byteLength >= WARNING_TILE_MIN && up.body.byteLength <= WARNING_TILE_MAX) return emptyTile();
  return imageResponse(up.body, up.type, 86400);
}

export async function GET(req: Request) {
  if (!sameSite(req)) return emptyTile();
  const sp = new URL(req.url).searchParams;
  const z = Number(sp.get('z'));
  const x = Number(sp.get('x'));
  const y = Number(sp.get('y'));
  const year = sp.get('year') || '2025';
  const n = 2 ** z;
  if (
    !Number.isInteger(z) || z < 0 || z > MAX_LEVEL ||
    !Number.isInteger(x) || !Number.isInteger(y) ||
    x < 0 || y < 0 || x >= n || y >= n ||
    !ALLOWED_YEARS.has(year)
  ) {
    return emptyTile();
  }

  // 中国及周边：一律天地图
  if (intersectsChina(x, y, z)) return tiandituFallback(z, x, y);

  // 境外：优先 Sentinel-2 cloudless 年度镶嵌（超过 16 级时裁切父瓦片对应象限并放大，避免错位重复）
  const srcLevel = Math.min(z, 16);
  const shift = z - srcLevel;
  const parentX = x >> shift;
  const parentY = y >> shift;
  const eoxUrl = `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-${year}_3857/default/g/${srcLevel}/${parentY}/${parentX}.jpg`;
  const up = await fetchUpstream(eoxUrl);
  // EOX 无数据（如海面）返回约 116 字节透明占位图；此时回退天地图
  if (up && up.body.byteLength >= 200) {
    if (shift === 0) return imageResponse(up.body, up.type, 604800);
    const parts = 1 << shift;
    const src = Math.max(1, Math.floor(256 / parts));
    const left = Math.min(255, (x - (parentX << shift)) * src);
    const top = Math.min(255, (y - (parentY << shift)) * src);
    try {
      const cropped = await sharp(Buffer.from(up.body))
        .extract({ left, top, width: Math.min(src, 256 - left), height: Math.min(src, 256 - top) })
        .resize(256, 256)
        .jpeg({ quality: 84 })
        .toBuffer();
      return imageResponse(cropped.buffer.slice(cropped.byteOffset, cropped.byteOffset + cropped.byteLength), 'image/jpeg', 604800);
    } catch {
      return imageResponse(up.body, up.type, 604800);
    }
  }
  return tiandituFallback(z, x, y);
}
