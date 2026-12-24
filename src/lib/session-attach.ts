import { NextResponse } from 'next/server';
import { recordVisit } from './account-db';
import {
  DEVICE_COOKIE,
  SESSION_COOKIE,
  signSessionFor,
  type SessionIdentity,
} from './auth';

export function clientIp(req: Request): string {
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const hops = forwarded.split(',').map((part) => part.trim()).filter(Boolean);
    if (hops.length) return hops[hops.length - 1];
  }
  return 'unknown';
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
  const requestHost = (req.headers.get('host') || '').replace(/:\d+$/, '').toLowerCase();
  if (requestHost === 'dianying.online' || requestHost === 'www.dianying.online') {
    return 'https://dianying.online';
  }
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'http';
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host') || 'localhost';
  // 通过已配置主域的裸域 / www 别名访问时（例如 www.dianying.online ↔ dianying.online），
  // 统一回落到主域 HTTPS 源，避免 QQ / 微信回调地址因带 www. 或 http 触发 100010 校验失败。
  const canonical = process.env.ALIYUN_ONE_TAP_ORIGIN?.trim();
  if (canonical) {
    try {
      const target = new URL(canonical);
      const reqHost = host.replace(/:\d+$/, '').toLowerCase();
      const bare = target.hostname.toLowerCase().replace(/^www\./, '');
      if (
        (target.protocol === 'https:' || target.protocol === 'http:') &&
        isValidSharedHost(bare) &&
        (reqHost === bare || reqHost === `www.${bare}`)
      ) {
        return target.origin;
      }
    } catch {
      /* 忽略非法配置 */
    }
  }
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

function requestHostname(req: Request): string {
  const headerHost =
    req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    req.headers.get('host')?.trim();
  if (headerHost) {
    return headerHost.replace(/:\d+$/, '').toLowerCase();
  }
  try {
    return new URL(req.url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function isValidSharedHost(host: string): boolean {
  if (!host || !host.includes('.') || host === 'localhost') return false;
  if (/^[\d.:[\]]+$/.test(host)) return false;
  return /^[a-z0-9.-]+$/.test(host);
}

/**
 * 在裸域与 www 子域之间共享会话 Cookie（例如 dianying.online ↔ www.dianying.online），
 * 仅在配置了 COOKIE_DOMAIN 或当前请求命中已配置主域（ALIYUN_ONE_TAP_ORIGIN / OAUTH_REDIRECT_BASE）的裸域/www 时启用，
 * 不影响 localhost、IP 或第三方域名。
 */
export function sessionCookieDomain(req: Request): string | undefined {
  const host = requestHostname(req);
  if (!isValidSharedHost(host)) return undefined;

  const explicit = process.env.COOKIE_DOMAIN?.trim().toLowerCase();
  if (explicit) {
    const bare = explicit.replace(/^\.+/, '');
    if (isValidSharedHost(bare) && (host === bare || host.endsWith(`.${bare}`))) {
      return `.${bare}`;
    }
    return undefined;
  }

  for (const rawOrigin of [process.env.ALIYUN_ONE_TAP_ORIGIN, process.env.OAUTH_REDIRECT_BASE]) {
    const trimmed = rawOrigin?.trim();
    if (!trimmed) continue;
    try {
      const bare = new URL(trimmed).hostname.toLowerCase().replace(/^www\./, '');
      if (isValidSharedHost(bare) && (host === bare || host === `www.${bare}`)) {
        return `.${bare}`;
      }
    } catch {
      /* 忽略非法配置 */
    }
  }
  return undefined;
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
  return { session, secure: cookieSecure(req), domain: sessionCookieDomain(req) };
}

export function writeSessionCookies(
  res: NextResponse,
  packed: ReturnType<typeof createSession>
) {
  const domainOpt = packed.domain ? { domain: packed.domain } : {};
  res.cookies.set(SESSION_COOKIE, packed.session.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: packed.secure,
    maxAge: Math.floor((packed.session.expiresAt - Date.now()) / 1000),
    path: '/',
    ...domainOpt,
  });
  // 不再签发 180 天本机免密设备凭证，并主动清理旧版浏览器残留，
  // 防止同一设备上曾经登录过的管理员或他人账号被一键免密接管。
  res.cookies.set(DEVICE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: packed.secure,
    maxAge: 0,
    path: '/',
    ...domainOpt,
  });
  if (packed.domain) {
    // 同时清理升级前可能残留的 host-only 同名 Cookie，避免重新登录或切号时旧 host-only 会话遮盖新共享域会话
    const hostOnlyClear = `Path=/; Max-Age=0; HttpOnly; SameSite=Lax${packed.secure ? '; Secure' : ''}`;
    res.headers.append('Set-Cookie', `${SESSION_COOKIE}=; ${hostOnlyClear}`);
    res.headers.append('Set-Cookie', `${DEVICE_COOKIE}=; ${hostOnlyClear}`);
  }
}

/** 登出时同时清理 host-only 与共享域 Cookie，避免残留旧会话导致无法退出 */
export function clearSessionCookies(res: NextResponse, req: Request) {
  const secure = cookieSecure(req);
  const domain = sessionCookieDomain(req);
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure, maxAge: 0, path: '/' });
  res.cookies.set(DEVICE_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure, maxAge: 0, path: '/' });
  if (domain) {
    const attrs = `Path=/; Domain=${domain}; Max-Age=0; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
    res.headers.append('Set-Cookie', `${SESSION_COOKIE}=; ${attrs}`);
    res.headers.append('Set-Cookie', `${DEVICE_COOKIE}=; ${attrs}`);
  }
}
