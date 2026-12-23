import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, checkRateLimit, clearRateLimit, isPasswordConfigured, readCookie, sessionIdentityFromRequest } from '@/lib/auth';
import { bindVerifiedPhone, getOAuthUser } from '@/lib/account-db';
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
import { findByContact, findById, registerVerifiedContact, toIdentity } from '@/lib/users';

export const runtime = 'nodejs';

const PROVIDER = 'aliyun-phone';
const COOKIE_PATH = '/api/auth/carrier';
const cookie = { httpOnly: true, sameSite: 'strict', secure: true, path: COOKIE_PATH } as const;
const MAX_ATTEMPTS = 1024;

type Attempt = { session: string; expiresAt: number } & (
  | { stage: 'prepared' | 'verifying' }
  | { stage: 'verified'; phone: string }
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
      attempts.set(challenge, { ...verifying, stage: 'verified', phone });
      console.info('[carrier] Number verified, waiting for confirmation');
      return json({
        success: true,
        maskedPhone: `${phone.slice(0, 3)}****${phone.slice(-4)}`,
        action: session && session.role !== 'guest' ? 'bind' : 'login',
      });
    } catch {
      attempts.delete(challenge);
      return fail('运营商未能验证本机号码，请检查移动数据后重新授权', 422);
    }
  }

  if (attempt.stage !== 'verified') return fail('请先完成运营商号码授权', 409);
  attempts.delete(challenge);
  if (isPrivilegedSession) {
    return fail('管理员账号不可使用本机号码一键登录或绑定，请先退出管理员账号', 403);
  }
  const { phone } = attempt;
  try {
    const active = session && session.role !== 'guest' ? findById(session.sub) : null;
    if (session && session.role !== 'guest' && !active) return expired();
    let user = getOAuthUser(PROVIDER, phone);
    if (!user) {
      const existing = findByContact('sms', phone);
      if (existing && (existing.role === 'admin' || existing.role === 'developer')) {
        return fail('管理员账号不可通过本机号码一键登录，请使用管理员登录入口', 403);
      }
      if (existing && !active && existing.role === 'user') {
        // 运营商核验通过的手机号已绑定普通账号时，直接关联并登录
        bindVerifiedPhone(existing, phone, PROVIDER);
        user = findById(existing.id);
      } else if (existing && existing.id !== active?.id) {
        return fail('请先退出当前账号，或使用原账号登录后再绑定此手机号', 409);
      } else if (active) {
        if (active.role !== 'user' || (active.phone && active.phone !== phone)) {
          return fail('当前账号无法绑定此次授权的手机号', 409);
        }
        bindVerifiedPhone(active, phone, PROVIDER);
        user = findById(active.id);
      } else {
        const registered = registerVerifiedContact('sms', phone, randomBytes(24).toString('base64url'), PROVIDER);
        user = registered.user ?? null;
      }
    }
    if (user && (user.role === 'admin' || user.role === 'developer')) {
      return fail('管理员账号不可通过本机号码一键登录，请使用管理员登录入口', 403);
    }
    if (!user || user.role !== 'user' || (active && user.id !== active.id)) {
      return fail('请先退出当前账号，再用此号码登录', 409);
    }
    const identity = toIdentity(user);
    const res = json({ success: true, user: identity });
    writeSessionCookies(res, createSession(identity, req, 'carrier'));
    res.cookies.set(CARRIER_COOKIE, '', { ...cookie, maxAge: 0 });
    clearRateLimit(limitKey);
    return res;
  } catch {
    return fail('暂时无法完成账号登录，请稍后重试', 500);
  }
}
