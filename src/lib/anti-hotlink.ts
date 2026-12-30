import { NextResponse } from 'next/server';

/**
 * 站内资源防盗链 / 防白嫖守卫：
 * 防止第三方网站直接把本站的 `/api/proxy`、`/api/live/stream`、`/api/search`、`/api/detail`
 * 嵌入其网页，把本站服务器变成他人的免费带宽跳板或采集源。
 *
 * 判定逻辑（零误伤 Web / Android Tauri / Windows Tauri / 移动端无 Referer 播放器）：
 * 1. 若浏览器发送 `Sec-Fetch-Site: cross-site`（即使对方加了 no-referrer 也会发送）→ 立即 403；
 * 2. 若携带 `Origin` 或 `Referer`，其主机必须属于本站（忽略 www. 与端口）或 Tauri 客户端本地壳；
 *    其他外部域名一律 403。
 */

function normalizeHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '');
}

function isAllowedOriginHost(host: string, expectedHost: string): boolean {
  const h = normalizeHost(host);
  if (!h) return false;
  if (h === expectedHost) return true;
  // 允许桌面端 / 安卓端 Tauri 客户端壳访问
  if (h === 'tauri.localhost' || h === 'localhost' || h === '127.0.0.1') return true;
  return false;
}

export function isExternalHotlink(req: Request): boolean {
  // 1) 现代浏览器跨站请求标记（防对方隐藏 Referer 绕过）
  const fetchSite = (req.headers.get('sec-fetch-site') || '').trim().toLowerCase();
  if (fetchSite === 'cross-site') return true;

  // 2) 检查 Origin / Referer 来源域名
  let reqHost = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').trim();
  if (!reqHost) {
    try {
      reqHost = new URL(req.url).host;
    } catch {
      reqHost = '';
    }
  }
  const expected = normalizeHost(reqHost);
  if (!expected) return false;

  const sources = [req.headers.get('origin'), req.headers.get('referer')].filter(
    (v): v is string => Boolean(v && v.trim() && v.trim() !== 'null')
  );
  if (sources.length === 0) return false;

  for (const raw of sources) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'tauri:' || u.protocol === 'capacitor:' || u.protocol === 'file:') {
        continue;
      }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      if (!isAllowedOriginHost(u.host, expected)) {
        return true;
      }
    } catch {
      return true;
    }
  }
  return false;
}

/** 命中外站盗链时返回 403，放行返回 null */
export function guardAntiHotlink(req: Request): NextResponse | null {
  if (!isExternalHotlink(req)) return null;
  return NextResponse.json(
    { error: '拒绝外站盗链，本站资源仅供站内与官方客户端访问', blocked: true },
    { status: 403, headers: { 'Cache-Control': 'no-store' } }
  );
}
