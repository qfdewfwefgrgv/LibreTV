import { fetchGoogle, lonLatToTile } from './map-google';

/**
 * Google 街景网页端内部接口（无需 API key）：
 * - SingleImageSearch：按坐标查最近全景，返回拍摄年月、地址、车头朝向和相邻点位链接
 * - photometa/ac/v1：z17 瓦片内的全部官方街景覆盖点（Google Maps 上的「蓝线」数据来源）
 * 所有请求均由服务端经 CONNECT 隧道发出，浏览器只访问本站路由。
 */

export const META_URL =
  'https://maps.googleapis.com/$rpc/google.internal.maps.mapsjs.v1.MapsJsInternalService/SingleImageSearch';

export type PanoLink = { id: string; lat: number; lng: number; yaw: number };
export type PanoInfo = {
  id: string;
  lat: number;
  lng: number;
  heading: number;
  date: string;
  address: string;
  links: PanoLink[];
};

export function metaQuery(lat: number, lon: number, radius = 120) {
  // 官方街景车全景（[2,true,2]），过滤掉用户上传的无法透视渲染的球片
  return JSON.stringify([
    ['apiv3', null, null, null, 'US', null, null, null, null, null, [[0]]],
    [[null, null, lat, lon], radius],
    [null, ['en', 'US'], null, null, null, null, null, null, [2], null, [[[2, true, 2]]]],
    [[1, 2, 3, 4, 8, 6]],
  ]);
}

/** 解析 SingleImageSearch 响应：最近全景信息 + 可沿道路行走的相邻点位 */
export function parsePano(raw: string): PanoInfo | null {
  let d: unknown[];
  try {
    d = JSON.parse(raw) as unknown[];
  } catch {
    return null;
  }
  const b = d[1] as unknown[] | undefined;
  if (!b || !Array.isArray(b[1]) || typeof b[1][1] !== 'string') return null;
  const id = b[1][1] as string;
  const loc = (b[5] as unknown[])?.[0] as unknown[] | undefined;
  const coord = (loc?.[1] as unknown[])?.[0] as unknown[] | undefined;
  const lat = Number(coord?.[2]);
  const lng = Number(coord?.[3]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const orient = (loc?.[1] as unknown[])?.[2] as unknown[] | undefined;
  const heading = Number(orient?.[0]) || 0;
  const ym = (b[6] as unknown[])?.[7] as unknown[] | undefined;
  const date = Array.isArray(ym) && ym.length >= 2 ? `${ym[0]}-${String(ym[1]).padStart(2, '0')}` : '';
  let address = '';
  try {
    const addr = (b[3] as unknown[])?.[2] as unknown[] | undefined;
    address = Array.isArray(addr) ? addr.map((x) => String((x as unknown[])?.[0] ?? '')).filter(Boolean).join(' / ') : '';
  } catch {
    address = '';
  }

  const links: PanoLink[] = [];
  const rows = (loc?.[3] as unknown[])?.[0] as unknown[] | undefined;
  if (Array.isArray(rows)) {
    for (const r of rows) {
      try {
        const row = r as unknown[];
        const linkId = ((row[0] as unknown[])?.[1] as string) || '';
        const ll = (row[2] as unknown[])?.[0] as unknown[] | undefined;
        const la = Number(ll?.[2]);
        const ln = Number(ll?.[3]);
        const yaw = Number(((row[2] as unknown[])?.[2] as unknown[])?.[0]);
        if (!linkId || linkId === id || !Number.isFinite(la) || !Number.isFinite(ln) || !Number.isFinite(yaw)) continue;
        links.push({ id: linkId, lat: la, lng: ln, yaw });
      } catch {
        // 忽略单条异常
      }
    }
  }
  return { id, lat, lng, heading, date, address, links };
}

/** 按坐标查最近全景（附带相邻点位，用于「点一下走进街景」与沿路前进/后退） */
export async function lookupPano(lat: number, lng: number): Promise<PanoInfo | null> {
  const meta = await fetchGoogle(META_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json+protobuf', 'x-user-agent': 'grpc-web-javascript/0.1' },
    body: metaQuery(lat, lng, 120),
    timeoutMs: 12_000,
  });
  return meta ? parsePano(meta.body.toString('utf8')) : null;
}

/** 上游完全连不上时，不能把失败说成「这里没有街景」 */
export async function googleStreetViewReachable(): Promise<boolean> {
  const meta = await fetchGoogle(META_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json+protobuf', 'x-user-agent': 'grpc-web-javascript/0.1' },
    body: metaQuery(35.6812, 139.7671, 80),
    timeoutMs: 8_000,
  });
  return Boolean(meta && meta.body.length > 20);
}

export function coverageUrl(x: number, y: number, z = 17) {
  return `https://www.google.com/maps/photometa/ac/v1?pb=!1m1!1smaps_sv.tactile!6m3!1i${x}!2i${y}!3i${z}!8b1`;
}

/** 解析 photometa 覆盖层：)]}'\n[null,[null,[rows...]]] */
export function parseCoverage(raw: string): Array<{ id: string; lat: number; lng: number }> {
  if (!raw.startsWith(")]}'")) return [];
  let arr: unknown;
  try {
    arr = JSON.parse(raw.slice(raw.indexOf('\n') + 1));
  } catch {
    return [];
  }
  const d = arr as unknown[];
  const rows = ((d[1] as unknown[])?.[1] as unknown[] | undefined) || [];
  const out: Array<{ id: string; lat: number; lng: number }> = [];
  for (const r of rows) {
    try {
      const row = r as unknown[];
      const id = ((row[0] as unknown[])?.[0] as unknown[])?.[1];
      const ll = ((row[0] as unknown[])?.[2] as unknown[])?.[0] as unknown[] | undefined;
      const lat = Number(ll?.[2]);
      const lng = Number(ll?.[3]);
      if (typeof id === 'string' && /^[A-Za-z0-9_-]{10,200}$/.test(id) && Number.isFinite(lat) && Number.isFinite(lng)) {
        out.push({ id, lat, lng });
      }
    } catch {
      // 忽略单条异常
    }
  }
  return out;
}

/** 有并发上限的批量执行 */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

/** 覆盖中心点附近半径（米）所需的 z17 瓦片，最多 25 块 */
export function coverageTiles(lat: number, lng: number, radiusMeters: number): Array<{ x: number; y: number }> {
  const z = 17;
  const c = lonLatToTile(lng, lat, z);
  const latRad = (lat * Math.PI) / 180;
  const mPerDegLat = 111_320;
  const mPerDegLng = 111_320 * Math.max(0.05, Math.cos(latRad));
  const dLat = radiusMeters / mPerDegLat;
  const dLng = radiusMeters / mPerDegLng;
  const n = 2 ** z;
  const tileX = (lon: number) => Math.max(0, Math.min(n - 1, Math.floor(((lon + 180) / 360) * n)));
  const tileY = (la: number) => {
    const r = (la * Math.PI) / 180;
    return Math.max(0, Math.min(n - 1, Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)));
  };
  const x0 = tileX(lng - dLng);
  const x1 = tileX(lng + dLng);
  const y0 = tileY(lat + dLat);
  const y1 = tileY(lat - dLat);
  const tiles: Array<{ x: number; y: number }> = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tiles.push({ x, y });
  // 中心瓦片优先，且总数封顶，避免一次向上游打太多请求
  tiles.sort((a, b) => Math.abs(a.x - c.x) + Math.abs(a.y - c.y) - (Math.abs(b.x - c.x) + Math.abs(b.y - c.y)));
  return tiles.slice(0, 25);
}
