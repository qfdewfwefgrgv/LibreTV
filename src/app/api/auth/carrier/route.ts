import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { checkRateLimit, clearRateLimit, isPasswordConfigured, readCookie, sessionIdentityFromRequest } from '@/lib/auth';
import { bindVerifiedPhone, getOAuthUser } from '@/lib/account-db';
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

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function fail(error: string, status = 400) {
  return json({ success: false, error }, status);
}

export async function POST(req: Request) {
  const config = carrierAuthConfig();
  if (!config || !isPasswordConfigured()) return fail('本机号码授权尚未配置', 503);
  if (req.headers.get('origin') !== config.origin || isCrossSiteWrite(req)) return fail('请从 LibreTV 页面发起授权', 403);
  if (!req.headers.get('content-type')?.startsWith('application/json')) return fail('请求格式错误', 415);
  const limitKey = `carrier:${clientIp(req)}`;
  if (!checkRateLimit(limitKey)) return fail('授权尝试次数过多，请稍后重试', 429);

  const body = await req.json().catch(() => null) as { stage?: unknown; challenge?: unknown; spToken?: unknown } | null;
  if (body?.stage === 'prepare') {
    try {
      const tokens = await prepareCarrierLogin(config);
      const challenge = issueCarrierChallenge();
      const res = json({ success: true, ...tokens, challenge });
      res.cookies.set(CARRIER_COOKIE, challenge, { ...cookie, maxAge: CARRIER_CHALLENGE_SECONDS });
      return res;
    } catch {
      return fail('暂时无法发起号码授权，请稍后重试', 502);
    }
  }
  if (body?.stage !== 'complete' || typeof body.spToken !== 'string' || !body.spToken.trim() || body.spToken.length > 8192) {
    return fail('没有收到运营商授权凭证，请重新授权');
  }
  if (!verifyCarrierChallenge(body.challenge, readCookie(req.headers.get('cookie'), CARRIER_COOKIE))) {
    return fail('授权已过期，请从原页面重新授权');
  }

  let phone: string;
  try {
    phone = await verifyCarrierPhone(config, body.spToken);
  } catch {
    return fail('运营商未能验证本机号码，请检查移动数据后重新授权', 422);
  }

  try {
    const session = sessionIdentityFromRequest(req);
    const active = session && session.role !== 'guest' ? findById(session.sub) : null;
    let user = getOAuthUser(PROVIDER, phone);
    if (!user) {
      const existing = findByContact('sms', phone);
      if (existing && existing.id !== active?.id) {
        return fail('请先登录已绑定该手机号的账号，再从「我的」开通本机号登录', 409);
      }
      if (active) {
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
