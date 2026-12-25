import http from 'node:http';
import https from 'node:https';
import sharp from 'sharp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Google Maps 高清影像代理（与 google.com/maps 同源瓦片，最高 20 级）。
 *
 * - 中国及周边（含台湾、海南、南海诸岛）：只走天地图 img/vec + cia/cva 合成，
 *   保证境内底图合规；绝不向 Google 请求中国区域瓦片。
 * - 其他区域：Google Maps 瓦片（s 卫星 / y 混合含注记 / m 街道），
 *   支持本机代理（如 Clash 7890）通过 CONNECT 隧道访问；失败时依次回退
 *   EOX Sentinel-2 2025 与天地图，避免出现空洞。
 * - 浏览器只访问本站 /api/map/google-tile，不直接接触 Google 或天地图密钥。
 */

type Style = 's' | 'y' | 'm';
type TileResult = { body: Buffer; type: string } | null;

const MAX_LEVEL = 20;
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

function imageResponse(body: Buffer, contentType: string, maxAge: number) {
  const type = contentType.split(';')[0] || 'image/jpeg';
  return new Response(new Uint8Array(body), {
    status: 200,
    headers: {
      'Content-Type': type.startsWith('image/') ? type : 'image/jpeg',
      'Cache-Control': `public, max-age=${maxAge}, stale-while-revalidate=604800`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function emptyTile() {
  return new Response(new Uint8Array(TRANSPARENT_PNG), {
    status: 200,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=20', 'X-Content-Type-Options': 'nosniff' },
  });
}

/** 收集可能可用的 HTTP 代理（管理员显式配置优先，其次本机常用端口） */
function proxyCandidates(): string[] {
  const list: string[] = [];
  for (const key of ['MAP_HTTP_PROXY', 'HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) {
    const v = process.env[key]?.trim();
    if (v && /^https?:\/\//i.test(v)) list.push(v);
  }
  for (const port of [7890, 7891, 10809, 10808]) {
    list.push(`http://127.0.0.1:${port}`);
  }
  return Array.from(new Set(list));
}

/** 经 HTTP CONNECT 隧道请求 HTTPS 上游，绕过 Node fetch 不支持系统代理的限制 */
function fetchViaTunnel(targetUrl: string, proxyUrl: string, timeoutMs: number): Promise<TileResult> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v: TileResult) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    let target: URL;
    let proxy: URL;
    try {
      target = new URL(targetUrl);
      proxy = new URL(proxyUrl);
    } catch {
      done(null);
      return;
    }
    const port = Number(target.port) || 443;
    const tunnelPath = `${target.hostname}:${port}`;
    let connect: http.ClientRequest;
    try {
      connect = http.request({
        host: proxy.hostname,
        port: Number(proxy.port) || 80,
        method: 'CONNECT',
        path: tunnelPath,
        headers: { Host: tunnelPath, 'User-Agent': BROWSER_UA },
        timeout: timeoutMs,
      });
    } catch {
      done(null);
      return;
    }
    connect.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        done(null);
        return;
      }
      const req = https.request(
        {
          host: target.hostname,
          port,
          path: `${target.pathname}${target.search}`,
          method: 'GET',
          socket,
          agent: false,
          servername: target.hostname,
          headers: {
            'User-Agent': BROWSER_UA,
            Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          },
          timeout: timeoutMs,
        } as unknown as https.RequestOptions,
        (up) => {
          if (up.statusCode !== 200) {
            socket.destroy();
            done(null);
            return;
          }
          const chunks: Buffer[] = [];
          up.on('data', (c: Buffer) => chunks.push(c));
          up.on('end', () => {
            const body = Buffer.concat(chunks);
            done(body.length > 0 ? { body, type: up.headers['content-type'] || 'image/jpeg' } : null);
          });
          up.on('error', () => {
            socket.destroy();
            done(null);
          });
        },
      );
      req.on('error', () => {
        socket.destroy();
        done(null);
      });
      req.on('timeout', () => req.destroy());
      req.end();
    });
    connect.on('error', () => done(null));
    connect.on('timeout', () => connect.destroy());
    connect.end();
  });
}

/** 直连或经已探测的代理抓取上游 */
let resolvedProxy: string | null | undefined; // undefined = 尚未探测到可用线路
/** 无代理且直连 Google 不可达时的冷却期：避免每张瓦片都卡 12 秒才回退到 EOX / 天地图 */
let googleDirectBlockedUntil = 0;
const GOOGLE_BLOCKED_COOLDOWN_MS = 5 * 60_000;

async function fetchUpstream(url: string, timeoutMs = 10_000, isGoogleHost = false): Promise<TileResult> {
  if (isGoogleHost) {
    if (resolvedProxy !== undefined) {
      const via = resolvedProxy ? await fetchViaTunnel(url, resolvedProxy, timeoutMs) : null;
      if (via) return via;
      if (resolvedProxy) resolvedProxy = undefined; // 线路失效，下次重新探测
    }
    for (const proxy of proxyCandidates()) {
      const via = await fetchViaTunnel(url, proxy, timeoutMs);
      if (via) {
        resolvedProxy = proxy;
        googleDirectBlockedUntil = 0;
        return via;
      }
    }
    if (Date.now() < googleDirectBlockedUntil) {
      return null;
    }
  }
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(isGoogleHost ? Math.min(timeoutMs, 4_000) : timeoutMs),
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length === 0) return null;
    if (isGoogleHost) {
      resolvedProxy = null; // 直连可用
      googleDirectBlockedUntil = 0;
    }
    return { body, type: res.headers.get('content-type') || 'image/jpeg' };
  } catch {
    if (isGoogleHost) googleDirectBlockedUntil = Date.now() + GOOGLE_BLOCKED_COOLDOWN_MS;
    return null;
  }
}

/** 天地图瓦片；“无影像”提示图替换为透明瓦片 */
async function tiandituTile(z: number, x: number, y: number, layer: 'img' | 'vec' | 'cia' | 'cva'): Promise<TileResult> {
  const tk = process.env.TIANDITU_TK?.trim();
  if (!tk) return null;
  const url = `https://t0.tianditu.gov.cn/${layer}_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&tk=${encodeURIComponent(tk)}`;
  const up = await fetchUpstream(url);
  if (!up) return null;
  if (z >= 10 && up.body.length >= WARNING_TILE_MIN && up.body.length <= WARNING_TILE_MAX) return null;
  return up;
}

/** 中国区域：把天地图底图与注记合成一张瓦片，保持与 Google 混合图一致的外观 */
async function chinaTile(z: number, x: number, y: number, style: Style): Promise<TileResult> {
  const layer = style === 'm' ? 'vec' : 'img';
  const label = style === 'm' ? 'cva' : 'cia';
  const base = await tiandituTile(z, x, y, layer);
  if (!base) return null;
  if (style !== 'y' || z > 17) return base;
  const labels = await tiandituTile(z, x, y, label);
  if (!labels || labels.body.length < 200) return base;
  try {
    const out = await sharp(base.body)
      .composite([{ input: labels.body }])
      .jpeg({ quality: 92 })
      .toBuffer();
    return { body: out, type: 'image/jpeg' };
  } catch {
    return base;
  }
}

export async function GET(req: Request) {
  if (!sameSite(req)) return emptyTile();
  const sp = new URL(req.url).searchParams;
  const z = Number(sp.get('z'));
  const x = Number(sp.get('x'));
  const y = Number(sp.get('y'));
  const style = (sp.get('style') || 'y') as Style;
  const n = 2 ** z;
  if (
    !Number.isInteger(z) || z < 0 || z > MAX_LEVEL ||
    !Number.isInteger(x) || !Number.isInteger(y) ||
    x < 0 || y < 0 || x >= n || y >= n ||
    !['s', 'y', 'm'].includes(style)
  ) {
    return emptyTile();
  }

  // 中国及周边：只走天地图，绝不请求 Google
  if (intersectsChina(x, y, z)) {
    const cn = await chinaTile(z, x, y, style);
    return cn ? imageResponse(cn.body, cn.type, 86400) : emptyTile();
  }

  // 境外：Google Maps 同源高清瓦片（mt0~mt3 轮询分流）
  const sub = (x + y) % 4;
  const googleUrl = `https://mt${sub}.google.com/vt/lyrs=${style}&hl=zh-CN&x=${x}&y=${y}&z=${z}`;
  const up = await fetchUpstream(googleUrl, 12_000, true);
  if (up && up.body.length >= 400 && !up.type.includes('text/html')) {
    return imageResponse(up.body, up.type, 604800);
  }

  // Google 不可达时：EOX 近期无云卫星兜底（仅卫星/混合），再兜底天地图
  if (style !== 'm' && z <= 16) {
    const eox = await fetchUpstream(
      `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/${z}/${y}/${x}.jpg`,
    );
    if (eox && eox.body.length >= 200) return imageResponse(eox.body, eox.type, 604800);
  }
  const fallback = await tiandituTile(z, x, y, style === 'm' ? 'vec' : 'img');
  if (fallback) return imageResponse(fallback.body, fallback.type, 86400);
  // EOX 最高 16 级。再往下没有新图时，裁切 16 级父瓦片放大，避免第一人称和村庄级变成透明黑块
  if (style !== 'm' && z > 16) {
    const enlarged = await upsampleEox(z, x, y);
    if (enlarged) return imageResponse(enlarged, 'image/jpeg', 86400);
  }
  return emptyTile();
}

async function upsampleEox(z: number, x: number, y: number): Promise<Buffer | null> {
  const shift = z - 16;
  const parentX = x >> shift;
  const parentY = y >> shift;
  const eox = await fetchUpstream(
    `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/16/${parentY}/${parentX}.jpg`,
  );
  if (!eox || eox.body.length < 200) return null;
  const parts = 1 << shift;
  const src = Math.max(1, Math.floor(256 / parts));
  const left = Math.min(255, (x - (parentX << shift)) * src);
  const top = Math.min(255, (y - (parentY << shift)) * src);
  try {
    return await sharp(eox.body)
      .extract({ left, top, width: Math.min(src, 256 - left), height: Math.min(src, 256 - top) })
      .resize(256, 256)
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    return null;
  }
}
