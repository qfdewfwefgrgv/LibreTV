import { NextResponse } from 'next/server';
import { distanceMeters, fetchGoogle, inChina, sameSite } from '@/lib/map-google';
import { coverageTiles, coverageUrl, mapLimit, parseCoverage } from '@/lib/map-streetview';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Google Maps 上的「蓝色街景覆盖线」数据：
 * 拉取中心点附近 z17 覆盖瓦片，返回官方全景点（前端连成蓝线 + 蓝点，点击即进入街景）。
 * 中国及周边按合规要求不请求、不返回 Google 街景覆盖。
 */
export async function GET(req: Request) {
  if (!sameSite(req)) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const lat = Number(sp.get('lat'));
  const lng = Number(sp.get('lng'));
  const radius = Math.max(120, Math.min(900, Number(sp.get('radius')) || 420));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180) {
    return NextResponse.json({ ok: false, error: 'invalid coordinates' }, { status: 400 });
  }
  if (inChina(lat, lng)) {
    return NextResponse.json(
      { ok: false, blocked: 'china', message: '中国及周边按底图合规要求使用天地图 / 百度全景街景' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const tiles = coverageTiles(lat, lng, radius);
  const results = await mapLimit(tiles, 8, async (t) => {
    const up = await fetchGoogle(coverageUrl(t.x, t.y), { timeoutMs: 10_000 });
    return up ? parseCoverage(up.body.toString('utf8')) : [];
  });

  const seen = new Set<string>();
  const points: Array<{ id: string; lat: number; lng: number }> = [];
  for (const rows of results) {
    for (const p of rows) {
      if (seen.has(p.id)) continue;
      if (distanceMeters(lat, lng, p.lat, p.lng) > radius * 1.35) continue;
      seen.add(p.id);
      points.push(p);
    }
  }
  points.sort((a, b) => distanceMeters(lat, lng, a.lat, a.lng) - distanceMeters(lat, lng, b.lat, b.lng));

  return NextResponse.json(
    { ok: true, center: { lat, lng }, radius, tiles: tiles.length, points: points.slice(0, 600), copyright: '© Google' },
    { headers: { 'Cache-Control': 'private, max-age=1800' } },
  );
}
