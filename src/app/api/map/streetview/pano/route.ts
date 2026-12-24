import { NextResponse } from 'next/server';
import { inChina, sameSite } from '@/lib/map-google';
import { googleStreetViewReachable, lookupPano } from '@/lib/map-streetview';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 「点一下走进高清街景」的核心接口：
 * 给定坐标 → 最近的官方全景 + 可沿道路前进/后退的相邻点位（含方位角）。
 * 中国及周边按合规要求拦截，改由百度全景街景承载。
 */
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
  const pano = await lookupPano(lat, lng);
  if (!pano) {
    const reachable = await googleStreetViewReachable();
    return NextResponse.json(
      {
        ok: false,
        empty: reachable,
        message: reachable
          ? '该位置附近暂无 Google 街景覆盖，试试点击蓝色覆盖点或城市道路'
          : '服务器暂时连不上 Google 街景检索，周围实景照片打不开。地球和第一人称仍可使用',
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return NextResponse.json(
    { ok: true, pano, copyright: '© Google' },
    { headers: { 'Cache-Control': 'private, max-age=3600' } },
  );
}
