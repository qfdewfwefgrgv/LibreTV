import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-auth-security-'));
process.env.DATA_DIR = dir;

import { closeAccountDb, updateUserPassword, updateUserRole } from '@/lib/account-db';
import { DEVICE_COOKIE, SESSION_COOKIE, signDeviceToken, signSessionFor } from '@/lib/auth';
import { createCaptcha } from '@/lib/captcha';
import { issueOtp } from '@/lib/otp';
import { issueScanTicket } from '@/lib/scan-ticket';
import { ensureAdmin, registerUser, toIdentity } from '@/lib/users';
import { sessionCookieDomain } from '@/lib/session-attach';
import { DELETE, GET, POST } from './route';
import { POST as confirmScan } from './scan/confirm/route';

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(() => {
  closeAccountDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

function captchaFields() {
  const captcha = createCaptcha();
  const svg = Buffer.from(captcha.image.slice(captcha.image.indexOf(',') + 1), 'base64').toString('utf8');
  const captchaCode = [...svg.matchAll(/>([^<])<\/text>/g)].map((m) => m[1]).join('');
  return { captchaId: captcha.id, captchaCode };
}

let ipIndex = 1;
async function post(body: unknown, cookie = '') {
  return POST(
    new Request('http://localhost/api/auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': `198.51.100.${ipIndex++}`,
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    })
  );
}

describe('登录权限隔离与本机免密安全防护', () => {
  it('管理员登录后绝不签发有效设备免密 Cookie，且会清理遗留设备 Cookie', async () => {
    const password = process.env.ADMIN_PASSWORD || 'admin';
    const res = await post({
      mode: 'admin',
      username: 'admin',
      password,
      ...captchaFields(),
    });
    expect(res.status).toBe(200);
    expect(res.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
    const deviceCookie = res.cookies.get(DEVICE_COOKIE);
    expect(!deviceCookie || deviceCookie.value === '' || deviceCookie.maxAge === 0).toBe(true);
  });

  it('mode=device 禁止通过设备凭证直接以管理员或普通用户免密登录，并清理遗留凭证', async () => {
    const admin = ensureAdmin()!;
    const adminDevice = signDeviceToken(toIdentity(admin)).token;
    const adminAttempt = await post({ mode: 'device' }, `${DEVICE_COOKIE}=${adminDevice}`);
    expect(adminAttempt.status).toBe(403);
    expect(adminAttempt.cookies.get(SESSION_COOKIE)).toBeUndefined();
    expect(adminAttempt.cookies.get(DEVICE_COOKIE)?.maxAge).toBe(0);

    const created = registerUser('normal-u1', 'user-pass-1');
    expect(created.user).toBeTruthy();
    const userDevice = signDeviceToken(toIdentity(created.user!)).token;
    const userAttempt = await post({ mode: 'device' }, `${DEVICE_COOKIE}=${userDevice}`);
    expect(userAttempt.status).toBe(403);
    expect(userAttempt.cookies.get(SESSION_COOKIE)).toBeUndefined();
    expect(userAttempt.cookies.get(DEVICE_COOKIE)?.maxAge).toBe(0);
  });

  it('普通密码登录入口拒绝管理员和开发者账号，防止与普通用户入口混用', async () => {
    const password = process.env.ADMIN_PASSWORD || 'admin';
    const denied = await post({
      mode: 'login',
      username: 'admin',
      password,
      ...captchaFields(),
    });
    expect(denied.status).toBe(403);
    expect(denied.cookies.get(SESSION_COOKIE)).toBeUndefined();
    const body = (await denied.json()) as { error?: string };
    expect(body.error).toContain('管理员');

    const ok = await post({
      mode: 'login',
      username: 'normal-u1',
      password: 'user-pass-1',
      ...captchaFields(),
    });
    expect(ok.status).toBe(200);
    expect(ok.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
    const deviceCookie = ok.cookies.get(DEVICE_COOKIE);
    expect(!deviceCookie || deviceCookie.value === '' || deviceCookie.maxAge === 0).toBe(true);
  });

  it('退出登录同时清除会话 Cookie 和设备 Cookie', async () => {
    const res = await DELETE(new Request('http://localhost/api/auth', { method: 'DELETE' }));
    expect(res.status).toBe(200);
    expect(res.cookies.get(SESSION_COOKIE)?.maxAge).toBe(0);
    expect(res.cookies.get(DEVICE_COOKIE)?.maxAge).toBe(0);
  });

  it('验证码登录入口拒绝管理员账号，防止绕过管理员登录入口', async () => {
    const { user: promoted } = registerUser('otp-admin', 'pass-1234', { channel: 'sms', target: '13600001234' });
    if (!promoted) throw new Error('未能创建测试账号');
    updateUserRole(promoted.id, 'admin');

    const issued = issueOtp('sms', '13600001234');
    const res = await post({
      mode: 'code',
      channel: 'sms',
      target: '13600001234',
      code: issued.code,
      ...captchaFields(),
    });
    expect(res.status).toBe(403);
    expect(res.cookies.get(SESSION_COOKIE)).toBeUndefined();
  });

  it('GET /api/auth 对库中已不存在的非访客账号返回 verified=false', async () => {
    const ghostCookie = `${SESSION_COOKIE}=${signSessionFor({
      sub: 'removed-user-id',
      username: 'removed',
      role: 'user',
    }).token}`;
    const res = await GET(new Request('http://localhost/api/auth', { headers: { cookie: ghostCookie } }));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(await res.json()).toEqual({ success: true, verified: false, user: null });
  });

  it('配置主域后在裸域与 www 子域共享会话 Cookie，且登出时双域清理', async () => {
    vi.stubEnv('ALIYUN_ONE_TAP_ORIGIN', 'https://dianying.online');
    expect(sessionCookieDomain(new Request('https://dianying.online/api/auth'))).toBe('.dianying.online');
    expect(sessionCookieDomain(new Request('https://www.dianying.online/api/auth'))).toBe('.dianying.online');
    expect(sessionCookieDomain(new Request('http://localhost:8080/api/auth'))).toBeUndefined();
    expect(sessionCookieDomain(new Request('https://other.example/api/auth'))).toBeUndefined();

    const logoutRes = await DELETE(
      new Request('https://dianying.online/api/auth', {
        method: 'DELETE',
        headers: { host: 'dianying.online', 'x-forwarded-proto': 'https' },
      })
    );
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.cookies.get(SESSION_COOKIE)?.maxAge).toBe(0);
    const setCookies = logoutRes.headers.getSetCookie();
    expect(setCookies.some((c) => c.startsWith(`${SESSION_COOKIE}=`) && c.includes('Domain=.dianying.online'))).toBe(true);
  });

  it('共享域登录写新会话 Cookie 时，同步清除旧版遗留的 host-only 同名 Cookie', async () => {
    vi.stubEnv('ALIYUN_ONE_TAP_ORIGIN', 'https://dianying.online');
    const loginRes = await POST(
      new Request('https://dianying.online/api/auth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          host: 'dianying.online',
          'x-forwarded-proto': 'https',
        },
        body: JSON.stringify({ password: 'libretv' }),
      })
    );
    expect(loginRes.status).toBe(200);
    const setCookies = loginRes.headers.getSetCookie();
    expect(
      setCookies.some(
        (c) =>
          c.startsWith(`${SESSION_COOKIE}=`) &&
          !c.startsWith(`${SESSION_COOKIE}=;`) &&
          c.includes('Domain=.dianying.online')
      )
    ).toBe(true);
    expect(
      setCookies.some(
        (c) =>
          c.startsWith(`${SESSION_COOKIE}=;`) &&
          c.includes('Max-Age=0') &&
          !c.includes('Domain=')
      )
    ).toBe(true);
    expect(
      setCookies.some(
        (c) =>
          c.startsWith(`${DEVICE_COOKIE}=;`) &&
          c.includes('Max-Age=0') &&
          !c.includes('Domain=')
      )
    ).toBe(true);
  });

  it('扫码确认禁止管理员把高权限会话交给另一台设备', async () => {
    const admin = ensureAdmin()!;
    const adminCookie = `${SESSION_COOKIE}=${signSessionFor(toIdentity(admin)).token}`;
    const ticket = issueScanTicket('wechat').ticket;
    const res = await confirmScan(
      new Request('http://localhost/api/auth/scan/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({ ticket }),
      })
    );
    expect(res.status).toBe(403);
  });

  it('已有的 5 位管理员密码仍可登录，不会因为长度被拒绝', async () => {
    const admin = ensureAdmin()!;
    const salt = crypto.randomBytes(16).toString('hex');
    const shortPassword = 'ab12c';
    vi.stubEnv('ADMIN_PASSWORD', shortPassword);
    updateUserPassword(admin.id, crypto.scryptSync(shortPassword, salt, 64).toString('hex'), salt);
    const res = await post({
      mode: 'admin',
      username: 'admin',
      password: shortPassword,
      ...captchaFields(),
    });
    expect(res.status).toBe(200);
    expect(res.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
  });

  it('生产环境未配置 ADMIN_PASSWORD 时绝不把 admin 密码重置为弱口令 admin', async () => {
    const admin = ensureAdmin()!;
    // 把 admin 密码哈希改成非 admin 的值，再模拟生产环境未配 ADMIN_PASSWORD
    updateUserPassword(admin.id, 'custom-strong-hash-not-admin');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ADMIN_PASSWORD', '');
    ensureAdmin();
    const res = await post({
      mode: 'admin',
      username: 'admin',
      password: 'admin',
      ...captchaFields(),
    });
    expect(res.status).toBe(401);
  });
});
