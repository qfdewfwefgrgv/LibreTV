import { NextResponse } from 'next/server';
import { recordVisit } from './account-db';
import {
  DEVICE_COOKIE,
  SESSION_COOKIE,
  signSessionFor,
  type SessionIdentity,
} from './auth';

export function clientIp(req: Request): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'
  );
}

export function publicOrigin(req: Request): string {
  const configured = process.env.OAUTH_REDIRECT_BASE?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.origin;
    } catch {
      /* 忽略非法配置，回退到请求头 */
    }
  }
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'http';
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host') || 'localhost';
  return `${proto}://${host}`;
}

/** 从 User-Agent 读出「设备类型 · 系统 · 浏览器」，给管理员看谁用什么设备访问。 */
export function clientDevice(req: Request): string {
  const ua = req.headers.get('user-agent') || '';
  const type = /iPad|Tablet/i.test(ua)
    ? '平板'
    : /Android|iPhone|Mobile|Windows Phone/i.test(ua)
      ? '手机'
      : '电脑';
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /Android/i.test(ua)
      ? 'Android'
      : /iPhone|iPad|iPod/i.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : '未知系统';
  const browser = /MicroMessenger/i.test(ua)
    ? '微信'
    : /QQ\//i.test(ua)
      ? 'QQ'
      : /Edg\//i.test(ua)
        ? 'Edge'
        : /Chrome\//i.test(ua)
          ? 'Chrome'
          : /Safari\//i.test(ua)
            ? 'Safari'
            : /Firefox\//i.test(ua)
              ? 'Firefox'
              : '其他浏览器';
  return `${type} · ${os} · ${browser}`;
}

/** 有 Sec-Fetch-Site 且不是本站或直接导航时，拒绝改状态。缺这个头的请求照常处理。 */
export function isCrossSiteWrite(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site');
  return site !== null && site !== 'same-origin' && site !== 'none';
}

function cookieSecure(req: Request): boolean {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  return (req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ?? 'http') === 'https';
}

export function createSession(identity: SessionIdentity, req: Request, method: string) {
  try {
    recordVisit({
      username: identity.username,
      role: identity.role,
      method,
      ip: clientIp(req),
      device: clientDevice(req),
    });
  } catch {
    // 访客记录写失败不影响登录
  }
  const session = signSessionFor(identity);
  return { session, secure: cookieSecure(req) };
}

export function writeSessionCookies(
  res: NextResponse,
  packed: ReturnType<typeof createSession>
) {
  res.cookies.set(SESSION_COOKIE, packed.session.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: packed.secure,
    maxAge: Math.floor((packed.session.expiresAt - Date.now()) / 1000),
    path: '/',
  });
  // 不再签发 180 天本机免密设备凭证，并主动清理旧版浏览器残留，
  // 防止同一设备上曾经登录过的管理员或他人账号被一键免密接管。
  res.cookies.set(DEVICE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: packed.secure,
    maxAge: 0,
    path: '/',
  });
}
