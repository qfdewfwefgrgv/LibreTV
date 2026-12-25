import http from 'node:http';
import https from 'node:https';

/** Google 地图网页端 UA：Google 街景瓦片接口会校验 UA，普通 fetch UA 会返回 403 */
export const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36';

export const CN_BOX = { west: 73, east: 135, south: 3, north: 54 };
export const EMPTY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

export type FetchResult = { body: Buffer; type: string } | null;

export function inChina(lat: number, lng: number): boolean {
  return lng >= CN_BOX.west && lng <= CN_BOX.east && lat >= CN_BOX.south && lat <= CN_BOX.north;
}

export function sameSite(req: Request): boolean {
  // 隐私浏览器或 WebView 可能剥离 Referer，优先信任浏览器同源标记 Sec-Fetch-Site: same-origin
  if (req.headers.get('sec-fetch-site') === 'same-origin') return true;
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

export function imageResponse(body: Buffer, contentType: string, maxAge: number) {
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

export function emptyImage(maxAge = 3600) {
  return new Response(new Uint8Array(EMPTY_PNG), {
    status: 200,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': `public, max-age=${maxAge}`, 'X-Content-Type-Options': 'nosniff' },
  });
}

function proxyCandidates(): string[] {
  const list: string[] = [];
  for (const key of ['MAP_HTTP_PROXY', 'HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) {
    const v = process.env[key]?.trim();
    if (v && /^https?:\/\//i.test(v)) list.push(v);
  }
  for (const port of [7890, 7891, 10809, 10808]) list.push(`http://127.0.0.1:${port}`);
  return Array.from(new Set(list));
}

/** 经 HTTP CONNECT 隧道请求 HTTPS 上游 */
function fetchTunnel(targetUrl: string, proxyUrl: string, timeoutMs: number, method: string, headers: Record<string, string>, body?: string): Promise<FetchResult> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v: FetchResult) => {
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
          method,
          socket,
          agent: false,
          servername: target.hostname,
          headers: { 'User-Agent': BROWSER_UA, ...headers },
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
            const buf = Buffer.concat(chunks);
            done(buf.length > 0 ? { body: buf, type: up.headers['content-type'] || 'application/octet-stream' } : null);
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
      if (body) req.write(body);
      req.end();
    });
    connect.on('error', () => done(null));
    connect.on('timeout', () => connect.destroy());
    connect.end();
  });
}

let resolvedProxy: string | null | undefined; // undefined = 未探测
/** 无代理且直连 Google 超时失败时的短冷却截止时间，避免每个请求都白等超时 */
let googleDirectBlockedUntil = 0;
const GOOGLE_BLOCKED_COOLDOWN_MS = 5 * 60_000;

/** 通用 Google 上游请求：自动选择可用代理，支持 GET / POST */
export async function fetchGoogle(
  url: string,
  options: { timeoutMs?: number; method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<FetchResult> {
  const timeoutMs = options.timeoutMs ?? 12_000;
  const method = options.method ?? 'GET';
  const headers = options.headers ?? {};
  const body = options.body;

  if (resolvedProxy !== undefined) {
    const via = resolvedProxy ? await fetchTunnel(url, resolvedProxy, timeoutMs, method, headers, body) : null;
    if (via) return via;
    if (resolvedProxy) resolvedProxy = undefined;
  }
  for (const proxy of proxyCandidates()) {
    const via = await fetchTunnel(url, proxy, timeoutMs, method, headers, body);
    if (via) {
      resolvedProxy = proxy;
      googleDirectBlockedUntil = 0;
      return via;
    }
  }
  if (Date.now() < googleDirectBlockedUntil) {
    return null;
  }
  try {
    const res = await fetch(url, {
      method,
      body,
      signal: AbortSignal.timeout(Math.min(timeoutMs, 5_000)),
      headers: { 'User-Agent': BROWSER_UA, ...headers },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) return null;
    resolvedProxy = null;
    googleDirectBlockedUntil = 0;
    return { body: buf, type: res.headers.get('content-type') || 'application/octet-stream' };
  } catch {
    googleDirectBlockedUntil = Date.now() + GOOGLE_BLOCKED_COOLDOWN_MS;
    return null;
  }
}

/** Web Mercator 瓦片坐标（z17 覆盖层用） */
export function lonLatToTile(lon: number, lat: number, z: number) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

/** 从 A 指向 B 的罗盘方位角（度） */
export function bearing(lat1: number, lon1: number, lat2: number, lon2: number) {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** 两点球面距离（米） */
export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
