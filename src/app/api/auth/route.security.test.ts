import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-auth-security-'));
process.env.DATA_DIR = dir;

import { closeAccountDb } from '@/lib/account-db';
import { DEVICE_COOKIE, SESSION_COOKIE, signDeviceToken } from '@/lib/auth';
import { createCaptcha } from '@/lib/captcha';
import { ensureAdmin, registerUser, toIdentity } from '@/lib/users';
import { DELETE, POST } from './route';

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
    const admin = ensureAdmin();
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
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(res.cookies.get(SESSION_COOKIE)?.maxAge).toBe(0);
    expect(res.cookies.get(DEVICE_COOKIE)?.maxAge).toBe(0);
  });
});
