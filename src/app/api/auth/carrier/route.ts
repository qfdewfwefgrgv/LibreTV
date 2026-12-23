import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  SESSION_COOKIE,
  checkRateLimit,
  clearRateLimit,
  isPasswordConfigured,
  readCookie,
  sessionIdentityFromRequest,
  type SessionIdentity,
} from '@/lib/auth';
import { bindVerifiedPhone } from '@/lib/account-db';
import { safeCarrierCodes, safeCarrierRequestId } from '@/lib/carrier-diagnostics';
import {
  CARRIER_CHALLENGE_SECONDS,
  CARRIER_COOKIE,
  carrierAuthConfig,
  issueCarrierChallenge,
  prepareCarrierLogin,
  verifyCarrierChallenge,
  verifyCarrierPhone,
} from '@/lib/carrier-auth';
import { clientIp, createSession, isCrossSiteWrite, writeSessionCookies } from '@/lib/session-attach';
import { findByContact, findById, toIdentity } from '@/lib/users';

export const runtime = 'nodejs';

const PROVIDER = 'aliyun-phone';
const COOKIE_PATH = '/api/auth/carrier';
const cookie = { httpOnly: true, sameSite: 'strict', secure: true, path: COOKIE_PATH } as const;
const MAX_ATTEMPTS = 1024;
const MAX_MIDDLE4_TRIES = 5;

type Attempt = { session: string; expiresAt: number } & (
  | { stage: 'prepared' | 'verifying' }
  | { stage: 'verified'; phone: string; wrongTries: number }
);

// 单实例部署。重启后，未确认的授权需要重新发起。
const attempts = new Map<string, Attempt>();
const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [challenge, attempt] of attempts) {
    if (attempt.expiresAt <= now) attempts.delete(challenge);
  }
}, 30_000);
cleanup.unref();

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function fail(error: string, status = 400) {
  return json({ success: false, error }, status);
}

function sessionKey(req: Request, cookies: string | null, session: ReturnType<typeof sessionIdentityFromRequest>) {
  return createHash('sha256')
    .update(JSON.stringify([session?.sub, session?.role, readCookie(cookies, SESSION_COOKIE), req.headers.get('authorization')]))
    .digest('base64url');
}

export async function POST(req: Request) {
  const config = carrierAuthConfig();
  if (!config || !isPasswordConfigured()) return fail('本机号码授权尚未配置', 503);
  if (req.headers.get('origin') !== config.origin || isCrossSiteWrite(req)) return fail('请从 LibreTV 页面发起授权', 403);
  if (!req.headers.get('content-type')?.startsWith('application/json')) return fail('请求格式错误', 415);
  const cookies = req.headers.get('cookie');
  const saved = readCookie(cookies, CARRIER_COOKIE);
  const session = sessionIdentityFromRequest(req);
  const sessionAccount = session && session.role !== 'guest' ? findById(session.sub) : null;
  const isPrivilegedSession =
    session?.role === 'admin' ||
    session?.role === 'developer' ||
    sessionAccount?.role === 'admin' ||
    sessionAccount?.role === 'developer';
  const owner = sessionKey(req, cookies, session);
  const limitKey = `carrier:${clientIp(req)}`;

  const body = await req.json().catch(() => null) as {
    stage?: unknown;
    challenge?: unknown;
    spToken?: unknown;
    middle4?: unknown;
    sdkStage?: unknown;
    sdkCode?: unknown;
    sdkCarrierCodes?: unknown;
    sdkRequestId?: unknown;
  } | null;
  if (body?.stage === 'prepare') {
    if (isPrivilegedSession) {
      return fail('管理员账号不可使用本机号码一键登录或绑定，请先退出管理员账号', 403);
    }
    if (!checkRateLimit(limitKey)) return fail('授权尝试次数过多，请稍后重试', 429);
    if (saved && attempts.get(saved)?.session === owner) attempts.delete(saved);
    if (attempts.size >= MAX_ATTEMPTS) return fail('号码授权繁忙，请稍后重试', 503);
    try {
      const tokens = await prepareCarrierLogin(config);
      if (attempts.size >= MAX_ATTEMPTS) return fail('号码授权繁忙，请稍后重试', 503);
      const challenge = issueCarrierChallenge();
      attempts.set(challenge, { session: owner, expiresAt: Date.now() + CARRIER_CHALLENGE_SECONDS * 1000, stage: 'prepared' });
      const res = json({ success: true, ...tokens, challenge });
      res.cookies.set(CARRIER_COOKIE, challenge, { ...cookie, maxAge: CARRIER_CHALLENGE_SECONDS });
      return res;
    } catch {
      return fail('暂时无法发起号码授权，请稍后重试', 502);
    }
  }
  if (body?.stage !== 'complete' && body?.stage !== 'confirm' && body?.stage !== 'cancel') {
    return fail('号码授权请求无效');
  }
  const expired = () => fail('授权已失效，请从原页面重新授权');
  if (typeof body.challenge !== 'string' || !verifyCarrierChallenge(body.challenge, saved)) {
    return expired();
  }
  const challenge = body.challenge;
  const attempt = attempts.get(challenge);
  if (!attempt || attempt.expiresAt <= Date.now() || attempt.session !== owner) return expired();

  if (body.stage === 'cancel') {
    attempts.delete(challenge);
    if (body.sdkStage === 'availability' || body.sdkStage === 'authorization' || body.sdkStage === 'closed') {
      const code = typeof body.sdkCode === 'string' && /^600\d{3}$/.test(body.sdkCode) ? body.sdkCode : 'none';
      const carrierCodes = safeCarrierCodes(body.sdkCarrierCodes);
      const requestId = safeCarrierRequestId(body.sdkRequestId);
      console.info('[carrier] H5 SDK ended', body.sdkStage, code, `operators=${carrierCodes.join(',') || 'none'}`, `requestId=${requestId ?? 'none'}`);
    }
    return json({ success: true });
  }
  if (body.stage === 'complete') {
    if (isPrivilegedSession) {
      attempts.delete(challenge);
      return fail('管理员账号不可使用本机号码一键登录或绑定，请先退出管理员账号', 403);
    }
    if (attempt.stage !== 'prepared') return fail('号码授权已提交，请重新授权', 409);
    if (typeof body.spToken !== 'string' || !body.spToken.trim() || body.spToken.length > 8192) {
      return fail('没有收到运营商授权凭证，请重新授权');
    }
    if (!checkRateLimit(limitKey)) return fail('授权尝试次数过多，请稍后重试', 429);
    const verifying: Attempt = { ...attempt, stage: 'verifying' };
    attempts.set(challenge, verifying);
    try {
      const phone = await verifyCarrierPhone(config, body.spToken);
      if (attempts.get(challenge) !== verifying || !verifyCarrierChallenge(challenge, saved)) return expired();
      attempts.set(challenge, { ...verifying, stage: 'verified', phone, wrongTries: 0 });
      console.info('[carrier] Number verified, waiting for confirmation');
      const prefix = phone.slice(0, 3);
      const suffix = phone.slice(-4);
      return json({
        success: true,
        maskedPhone: `${prefix}****${suffix}`,
        prefix,
        suffix,
        action: session && session.role !== 'guest' ? 'bind' : 'login',
      });
    } catch {
      attempts.delete(challenge);
      return fail('运营商未能验证本机号码，请检查移动数据后重新授权', 422);
    }
  }

  if (attempt.stage !== 'verified') return fail('请先完成运营商号码授权', 409);
  if (isPrivilegedSession) {
    attempts.delete(challenge);
    return fail('管理员账号不可使用本机号码一键登录或绑定，请先退出管理员账号', 403);
  }

  // 核验用户输入的手机号中间 4 位数字，确认确实为本机持有者本人
  const middle4 = typeof body.middle4 === 'string' ? body.middle4.trim() : '';
  if (!/^\d{4}$/.test(middle4)) {
    return fail('请输入手机号中间 4 位数字', 400);
  }
  const expectedMiddle4 = attempt.phone.slice(3, 7);
  const actualBuf = Buffer.from(middle4);
  const expectedBuf = Buffer.from(expectedMiddle4);
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    const nextTries = attempt.wrongTries + 1;
    if (nextTries >= MAX_MIDDLE4_TRIES) {
      attempts.delete(challenge);
      return fail('中间 4 位多次核验失败，请重新发起本机号码授权', 400);
    }
    attempts.set(challenge, { ...attempt, wrongTries: nextTries });
    return fail('手机号中间 4 位不正确，请重新输入', 400);
  }

  attempts.delete(challenge);
  const { phone } = attempt;
  try {
    const active = session && session.role !== 'guest' ? findById(session.sub) : null;
    if (session && session.role !== 'guest' && !active) return expired();

    // 已登录普通用户在「我的」中主动绑定本机号码
    if (active) {
      if (active.role !== 'user' || (active.phone && active.phone !== phone)) {
        return fail('当前账号无法绑定此次授权的手机号', 409);
      }
      const existing = findByContact('sms', phone);
      if (existing && existing.id !== active.id) {
        return fail('该手机号已绑定其他账号', 409);
      }
      bindVerifiedPhone(active, phone, PROVIDER);
      const updated = findById(active.id);
      if (!updated || updated.role !== 'user') return fail('当前账号无法绑定此次授权的手机号', 409);
      const identity = toIdentity(updated);
      const res = json({ success: true, user: identity });
      writeSessionCookies(res, createSession(identity, req, 'carrier'));
      res.cookies.set(CARRIER_COOKIE, '', { ...cookie, maxAge: 0 });
      clearRateLimit(limitKey);
      return res;
    }

    // 未登录 / 访客发起本机号码核验：验证中间 4 位一致后直接以访客身份在当前页登录，
    // 绝不以管理员或他人已注册账号身份登录，避免泄露或接管库内账号信息。
    const guestIdentity: SessionIdentity = { sub: 'guest', username: '访客', role: 'guest' };
    const res = json({ success: true, user: guestIdentity });
    writeSessionCookies(res, createSession(guestIdentity, req, 'carrier'));
    res.cookies.set(CARRIER_COOKIE, '', { ...cookie, maxAge: 0 });
    clearRateLimit(limitKey);
    return res;
  } catch {
    return fail('暂时无法完成账号登录，请稍后重试', 500);
  }
}
