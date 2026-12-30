import { NextResponse } from 'next/server';
import { bearing, distanceMeters, fetchGoogle, inChina, lonLatToTile, sameSite } from '@/lib/map-google';
import { coverageUrl, googleStreetViewReachable, lookupPano, parseCoverage } from '@/lib/map-streetview';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 当前坐标附近的 Google 街景全景列表（无需 API key，使用 Google Maps 网页端内部接口）。
 * - 中国及周边：直接返回 blocked，按合规要求引导用户使用天地图 / 百度全景。
 * - 境外：SingleImageSearch 查最近全景；photometa z17 覆盖层列出周围约 300 米内的官方全景。
 * - 前端只访问本站路由，Google 接口与 UA 均在服务端。
 */

type PanoPoint = {
  id: string;
  lat: number;
  lng: number;
  dist: number;
  bearing: number;
  date: string;
};

export async function GET(req: Request) {
  if (!sameSite(req)) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const lat = Number(sp.get('lat'));
  const lng = Number(sp.get('lng'));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180) {
    return NextResponse.json({ ok: false, error: 'invalid coordinates' }, { status: 400 });
  }
  if (inChina(lat, lng)) {
    return NextResponse.json(
      { ok: false, blocked: 'china', message: '中国及周边按底图合规要求使用天地图 / 百度全景街景' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // 最近全景（含拍摄年月、朝向、地址、相邻点位）
  const nearest = await lookupPano(lat, lng);

  // 周围覆盖层（同一 z17 瓦片内所有官方全景，约 300 米范围）
  const { x, y } = lonLatToTile(lng, lat, 17);
  const cov = await fetchGoogle(coverageUrl(x, y), { timeoutMs: 12_000 });
  const covered = cov ? parseCoverage(cov.body.toString('utf8')) : [];

  if (!nearest && covered.length === 0) {
    const reachable = await googleStreetViewReachable();
    return NextResponse.json(
      {
        ok: false,
        empty: reachable,
        message: reachable
          ? '该位置附近暂无 Google 街景覆盖，试试城市或主干道'
          : '服务器暂时连不上 Google 街景检索，周围实景照片打不开。地球和第一人称仍可使用',
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const candidates: Array<{ id: string; lat: number; lng: number; date: string }> = [];
  if (nearest) {
    candidates.push({ id: nearest.id, lat: nearest.lat, lng: nearest.lng, date: nearest.date });
    for (const l of nearest.links) {
      if (distanceMeters(lat, lng, l.lat, l.lng) <= 450) candidates.push({ id: l.id, lat: l.lat, lng: l.lng, date: '' });
    }
  }
  for (const p of covered) {
    if (distanceMeters(lat, lng, p.lat, p.lng) <= 450) candidates.push({ ...p, date: '' });
  }

  // 按距当前视野中心排序，去重并保证点位间距 ≥ 18 米
  const picked: PanoPoint[] = [];
  for (const c of candidates.sort((a, b) => distanceMeters(lat, lng, a.lat, a.lng) - distanceMeters(lat, lng, b.lat, b.lng))) {
    if (picked.some((p) => p.id === c.id)) continue;
    if (picked.some((p) => distanceMeters(p.lat, p.lng, c.lat, c.lng) < 18)) continue;
    picked.push({
      id: c.id,
      lat: c.lat,
      lng: c.lng,
      dist: Math.round(distanceMeters(lat, lng, c.lat, c.lng)),
      bearing: Math.round(bearing(c.lat, c.lng, lat, lng)),
      date: c.date,
    });
    if (picked.length >= 12) break;
  }

  return NextResponse.json(
    {
      ok: true,
      center: { lat, lng },
      nearest,
      points: picked,
      copyright: '© Google',
    },
    { headers: { 'Cache-Control': 'private, max-age=600' } },
  );
}
