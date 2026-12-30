import { NextResponse } from 'next/server';
import {
  DEVICE_COOKIE,
  SESSION_COOKIE,
  checkGuestCode,
  checkRateLimit,
  clearRateLimit,
  sessionIdentityFromRequest,
  type SessionIdentity,
} from '@/lib/auth';
import { verifyCaptcha } from '@/lib/captcha';
import { enforceDosGuard } from '@/lib/dos-guard';
import { clearSessionCookies, clientIp, createSession, isCrossSiteWrite, writeSessionCookies } from '@/lib/session-attach';
import { normalizeTarget, verifyOtp } from '@/lib/otp';
import { consumeSignupTicket, issueSignupTicket, peekSignupTicket } from '@/lib/signup-ticket';
import {
  ensureDeveloper,
  ensureAdmin,
  findByContact,
  findById,
  registerUser,
  registerVerifiedContact,
  toIdentity,
  verifyCredentials,
} from '@/lib/users';

export const runtime = 'nodejs';

type AuthMode = 'guest' | 'login' | 'register' | 'code' | 'setup' | 'device' | 'admin';

interface AuthBody {
  mode?: AuthMode;
  password?: string;
  username?: string;
  /** 注册时可绑定邮箱 */
  email?: string;
  /** 注册时可绑定手机号 */
  phone?: string;
  /** 验证码登录：channel + target + code */
  channel?: 'email' | 'sms';
  target?: string;
  code?: string;
  /** 新用户设密：验证码通过后下发的一次性凭证 */
  setupToken?: string;
  confirm?: string;
  captchaId?: string;
  captchaCode?: string;
}

/**
 * 签发会话，并顺带下发「本机免密凭证」。
 * 设备凭证只用于下次点「本机一键登录」换发会话，不能直接当 session 使用。
 */
function withSession(identity: SessionIdentity, req: Request, method: string) {
  const packed = createSession(identity, req, method);
  // token 同时下发到响应体，供外部/移动端存储后通过 Authorization: Bearer 调用 API；
  // 浏览器侧仍以 httpOnly Cookie 为准（防 XSS 窃取）。
  const res = NextResponse.json({
    success: true,
    user: identity,
    token: packed.session.token,
    expiresAt: packed.session.expiresAt,
  });
  writeSessionCookies(res, packed);
  return res;
}


/**
 * 登录方式：
 * - guest：访客口令登录，输入 libretv 即可（默认值，可用 GUEST_CODE 覆盖），不要求验证码
 * - login：用户名 + 密码
 * - register：注册并自动登录（可绑定邮箱/手机号）
 * - code：邮箱/手机号验证码登录（未注册自动建号）
 * - device：本机一键登录（用设备凭证换发会话）
 *
 * 除 guest / device 外，其余模式都要先通过图形验证码（一次性），防止脚本爆破。
 */
export async function POST(req: Request) {
  if (isCrossSiteWrite(req)) {
    return NextResponse.json({ success: false, error: '拒绝跨站请求' }, { status: 403 });
  }
  const dosDenied = enforceDosGuard(req, 'auth');
  if (dosDenied) return dosDenied;
  const ip = clientIp(req);
  if (!checkRateLimit(ip)) {
    return NextResponse.json({ success: false, error: '尝试次数过多，请 10 分钟后再试' }, { status: 429 });
  }

  let body: AuthBody = {};
  try {
    body = (await req.json()) as AuthBody;
  } catch {
    return NextResponse.json({ success: false, error: '请求格式错误' }, { status: 400 });
  }

  const mode: AuthMode = body.mode ?? (body.username ? 'login' : 'guest');

  // 确保内置账号（developer / admin）存在：任何认证请求都触发，
  // 避免首次登录时因账号尚未创建而被「用户名不存在」拦住。
  ensureDeveloper();
  ensureAdmin();

  // —— 停用旧版「本机设备 Cookie 免密登录」：防止共享设备/遗留 Cookie 直接以管理员或他人身份登录 ——
  if (mode === 'device') {
    const res = NextResponse.json(
      { success: false, error: '本机免密登录已停用，请使用本机号码一键登录或账号密码登录' },
      { status: 403 }
    );
    res.cookies.set(DEVICE_COOKIE, '', { httpOnly: true, sameSite: 'lax', maxAge: 0, path: '/' });
    return res;
  }

  const password = String(body.password ?? '');
  const username = String(body.username ?? '').trim();

  // —— 新用户设密：验证码已经核销，凭一次性凭证写入账号，不再要图片验证码 ——
  if (mode === 'setup') {
    const ticket = peekSignupTicket(body.setupToken);
    if (!ticket) {
      return NextResponse.json({ success: false, error: '设置密码已过期，请重新获取验证码' }, { status: 400 });
    }
    const confirm = String(body.confirm ?? '');
    if (password.length < 6) {
      return NextResponse.json({ success: false, error: '密码至少 6 位' }, { status: 400 });
    }
    if (password !== confirm) {
      return NextResponse.json({ success: false, error: '两次输入的密码不一致' }, { status: 400 });
    }
    const { user, error } = registerVerifiedContact(ticket.channel, ticket.target, password);
    if (!user) return NextResponse.json({ success: false, error: error ?? '注册失败' }, { status: 400 });
    consumeSignupTicket(body.setupToken);
    clearRateLimit(ip);
    return withSession(toIdentity(user), req, 'setup');
  }

  // —— 访客登录：只校验口令（默认 libretv），免图形验证码 ——
  if (mode === 'guest') {
    if (!checkGuestCode(password)) {
      return NextResponse.json({ success: false, error: '访客口令错误' }, { status: 401 });
    }
    clearRateLimit(ip);
    return withSession({ sub: 'guest', username: '访客', role: 'guest' }, req, 'guest');
  }

  // —— 图形验证码：一次性，校验后即作废 ——
  if (!verifyCaptcha(body.captchaId, body.captchaCode)) {
    return NextResponse.json(
      { success: false, error: '图形验证码错误或已过期，请刷新验证码后重试', captcha: true },
      { status: 400 }
    );
  }

  if (mode === 'code') {
    const channel = body.channel === 'sms' ? 'sms' : 'email';
    const normalized = normalizeTarget(channel, body.target ?? '');
    if (normalized.error || !normalized.target) {
      return NextResponse.json({ success: false, error: normalized.error }, { status: 400 });
    }
    const verdict = verifyOtp(channel, normalized.target, String(body.code ?? ''));
    if (!verdict.ok) {
      return NextResponse.json({ success: false, error: verdict.error }, { status: 401 });
    }
    const existing = findByContact(channel, normalized.target);
    if (existing) {
      if (existing.role === 'admin' || existing.role === 'developer') {
        return NextResponse.json(
          { success: false, error: '管理员账号请使用「管理员登录」入口登录' },
          { status: 403 }
        );
      }
      clearRateLimit(ip);
      return withSession(toIdentity(existing), req, 'code');
    }
    // 新用户：先不入库。前端弹出设密，提交后再把邮箱/手机号和密码写入数据库。
    const setupToken = issueSignupTicket(channel, normalized.target);
    clearRateLimit(ip);
    return NextResponse.json({ success: true, needsPassword: true, setupToken });
  }

  if (mode === 'register') {
    let contact: { channel: 'email' | 'sms'; target: string } | undefined;
    if (body.email && String(body.email).trim()) {
      const normalized = normalizeTarget('email', String(body.email));
      if (normalized.error || !normalized.target) {
        return NextResponse.json({ success: false, error: normalized.error }, { status: 400 });
      }
      contact = { channel: 'email', target: normalized.target };
    } else if (body.phone && String(body.phone).trim()) {
      const normalized = normalizeTarget('sms', String(body.phone));
      if (normalized.error || !normalized.target) {
        return NextResponse.json({ success: false, error: normalized.error }, { status: 400 });
      }
      contact = { channel: 'sms', target: normalized.target };
    }
    const { user, error } = registerUser(username, password, contact);
    if (!user) return NextResponse.json({ success: false, error: error ?? '注册失败' }, { status: 400 });
    clearRateLimit(ip);
    return withSession(toIdentity(user), req, 'register');
  }

  if (mode === 'admin') {
    const user = verifyCredentials(username, password);
    if (!user || (user.role !== 'admin' && user.role !== 'developer')) {
      return NextResponse.json({ success: false, error: '管理员账号或密码错误' }, { status: 401 });
    }
    clearRateLimit(ip);
    return withSession(toIdentity(user), req, 'admin');
  }

  // login：仅允许普通用户通过此入口登录，管理员/开发者必须走「管理员登录」
  const user = verifyCredentials(username, password);
  if (!user) {
    return NextResponse.json({ success: false, error: '用户名或密码错误' }, { status: 401 });
  }
  if (user.role === 'admin' || user.role === 'developer') {
    return NextResponse.json(
      { success: false, error: '管理员账号请使用「管理员登录」入口登录' },
      { status: 403 }
    );
  }
  clearRateLimit(ip);
  return withSession(toIdentity(user), req, 'password');
}

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

/** GET：当前会话身份（未登录或库中已删除的非访客账号返回 user: null）。兼容 Cookie 与 Authorization: Bearer */
export async function GET(req: Request) {
  const identity = sessionIdentityFromRequest(req);
  if (!identity) return NextResponse.json({ success: true, verified: false, user: null }, { headers: NO_STORE_HEADERS });
  // 角色可能在会话签发后被开发者改过（提升/取消管理员），或账号已被删除，必须以数据库最新状态为准
  if (identity.role !== 'guest') {
    const stored = findById(identity.sub);
    if (!stored) {
      return NextResponse.json({ success: true, verified: false, user: null }, { headers: NO_STORE_HEADERS });
    }
    return NextResponse.json(
      { success: true, verified: true, user: toIdentity(stored), trusted: true },
      { headers: NO_STORE_HEADERS }
    );
  }
  return NextResponse.json({ success: true, verified: true, user: identity }, { headers: NO_STORE_HEADERS });
}

/** DELETE：登出（同时清除会话 Cookie 与遗留设备 Cookie） */
export async function DELETE(req: Request) {
  if (isCrossSiteWrite(req)) {
    return NextResponse.json({ success: false, error: '拒绝跨站请求' }, { status: 403 });
  }
  const dosDenied = enforceDosGuard(req, 'auth');
  if (dosDenied) return dosDenied;
  const res = NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  clearSessionCookies(res, req);
  return res;
}
