import sharp from 'sharp';
import { emptyImage, fetchGoogle, imageResponse, sameSite } from '@/lib/map-google';
import { mapLimit } from '@/lib/map-streetview';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Google 街景照片代理（无需 API key）：
 * - mode=thumb：按 panoid + yaw 请求透视照片（用于「周围点位」缩略图和四方向照片）
 * - mode=pano：拼接 equirectangular 原始瓦片成 2:1 的 360° 全景图供 WebGL 球面查看器环视
 *   · 默认 zoom=2 → 4×2 瓦片 → 2048×1024（小窗图库）
 *   · quality=hd → zoom=3 → 8×4 瓦片 → 4096×2048（全屏高清街景，细节翻倍）
 * 中国区域不提供 Google 街景照片，前端有合规拦截。
 */

const PANO_ID = /^[A-Za-z0-9_-]{10,200}$/;
const clamp = (v: number, lo: number, hi: number, fallback: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;

/** 拼接后的全景内存缓存（同一全景反复进出街景时无需再次打 32 次上游请求） */
const panoCache = new Map<string, Buffer>();

function thumbUrl(id: string, yaw: number, pitch: number, w: number, h: number, fov: number) {
  const p = new URL('https://streetviewpixels-pa.googleapis.com/v1/thumbnail');
  p.searchParams.set('panoid', id);
  p.searchParams.set('cb_client', 'maps_sv.tactile');
  p.searchParams.set('w', String(w));
  p.searchParams.set('h', String(h));
  p.searchParams.set('yaw', String(yaw));
  p.searchParams.set('pitch', String(pitch));
  p.searchParams.set('thumbfov', String(fov));
  return p.toString();
}

function tileUrl(id: string, zoom: number, x: number, y: number) {
  const p = new URL('https://streetviewpixels-pa.googleapis.com/v1/tile');
  p.searchParams.set('cb_client', 'maps_sv.tactile');
  p.searchParams.set('panoid', id);
  p.searchParams.set('zoom', String(zoom));
  p.searchParams.set('x', String(x));
  p.searchParams.set('y', String(y));
  return p.toString();
}

/** 拼接 n×n/2 张 512 瓦片，裁成真实内容区后再放大到 2 的幂尺寸 */
async function stitchPano(id: string, zoom: 2 | 3) {
  const cols = zoom === 3 ? 8 : 4;
  const rows = zoom === 3 ? 4 : 2;
  const contentW = zoom === 3 ? 3328 : 1664;
  const contentH = zoom === 3 ? 1664 : 832;
  const outW = zoom === 3 ? 4096 : 2048;
  const outH = zoom === 3 ? 2048 : 1024;

  const jobs: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) jobs.push({ x, y });

  const fetchTile = async (j: (typeof jobs)[number]) => {
    let up = await fetchGoogle(tileUrl(id, zoom, j.x, j.y), { timeoutMs: 12_000 });
    if (!up || up.body.length < 900) up = await fetchGoogle(tileUrl(id, zoom, j.x, j.y), { timeoutMs: 12_000 });
    return { ...j, body: up && up.body.length >= 900 ? up.body : null };
  };
  const results = await mapLimit(jobs, 8, fetchTile);
  // 允许极少数空白瓦片（如极点/天空），但缺太多则判定失败
  const ok = results.filter((r) => r.body);
  if (ok.length < jobs.length - 2) return null;
  const composites = ok.map((r) => ({ input: r.body!, left: r.x * 512, top: r.y * 512 }));
  // 直接把瓦片合成到真实内容尺寸的画布上（超出部分由 sharp 自动裁掉）。
  // 不能在同一条 pipeline 里 extract/resize 后再 composite：sharp 会把 composite 排在 resize 之后，
  // 导致底部出现黑边且出现重复包裹。
  const { data, info } = await sharp({
    create: { width: contentW, height: contentH, channels: 3, background: '#000000' },
  })
    .composite(composites)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return sharp(data, { raw: { width: contentW, height: contentH, channels: info.channels } })
    .resize(outW, outH) // WebGL1 2 的幂尺寸，可无缝重复采样
    .jpeg({ quality: zoom === 3 ? 90 : 88 })
    .toBuffer();
}

function remember(key: string, body: Buffer) {
  panoCache.delete(key);
  panoCache.set(key, body);
  while (panoCache.size > 6) panoCache.delete(panoCache.keys().next().value as string);
}

export async function GET(req: Request) {
  if (!sameSite(req)) return emptyImage();
  const sp = new URL(req.url).searchParams;
  const id = sp.get('panoid') || '';
  const mode = sp.get('mode') === 'pano' ? 'pano' : 'thumb';
  if (!PANO_ID.test(id)) return emptyImage();

  if (mode === 'pano') {
    const zoom: 2 | 3 = sp.get('quality') === 'hd' ? 3 : 2;
    const key = `${id}:${zoom}`;
    let body = panoCache.get(key) || null;
    if (!body) {
      body = await stitchPano(id, zoom);
      // 高清拼接失败时降级到标准清晰度，保证街景一定能打开
      if (!body && zoom === 3) body = await stitchPano(id, 2);
      if (body) remember(key, body);
    }
    return body ? imageResponse(body, 'image/jpeg', 2_592_000) : emptyImage();
  }

  const yaw = clamp(Number(sp.get('yaw')), -720, 720, 0);
  const pitch = clamp(Number(sp.get('pitch')), -80, 80, 0);
  const fov = clamp(Number(sp.get('fov')), 30, 120, 90);
  const w = Math.round(clamp(Number(sp.get('w')), 160, 1024, 560));
  const h = Math.round(clamp(Number(sp.get('h')), 120, 768, 360));
  const up = await fetchGoogle(thumbUrl(id, yaw, pitch, w, h, fov), { timeoutMs: 12_000 });
  if (!up || up.body.length < 1000) return emptyImage();
  return imageResponse(up.body, up.type, 604800);
}
