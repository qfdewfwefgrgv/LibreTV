import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-admin-'));
process.env.DATA_DIR = dir;

import { SESSION_COOKIE, signSessionFor } from '@/lib/auth';
import { closeAccountDb } from '@/lib/account-db';
import { createCaptcha } from '@/lib/captcha';
import { registerUser } from '@/lib/users';
import { POST } from '../../auth/route';
import { GET } from './route';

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

async function post(body: unknown) {
  return POST(
    new Request('http://localhost/api/auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '203.0.113.8',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/122.0 Safari/537.36',
      },
      body: JSON.stringify(body),
    })
  );
}

function cookieHeader(token: string) {
  return `${SESSION_COOKIE}=${token}`;
}

describe('管理员平台信息', () => {
  it('未登录不能看，普通用户和伪造的管理员身份也不能看', async () => {
    const anonymous = await GET(new Request('http://localhost/api/admin/overview'));
    expect(anonymous.status).toBe(401);

    const created = registerUser('viewer01', 'viewer-pass');
    expect(created.user).toBeTruthy();
    const userToken = signSessionFor({
      sub: created.user!.id,
      username: created.user!.username,
      role: 'user',
    }).token;
    const asUser = await GET(
      new Request('http://localhost/api/admin/overview', { headers: { cookie: cookieHeader(userToken) } })
    );
    expect(asUser.status).toBe(403);

    const forged = signSessionFor({
      sub: created.user!.id,
      username: created.user!.username,
      role: 'admin',
    }).token;
    const asForged = await GET(
      new Request('http://localhost/api/admin/overview', { headers: { cookie: cookieHeader(forged) } })
    );
    expect(asForged.status).toBe(403);
  });

  it('普通账号不能走管理员登录', async () => {
    const denied = await post({
      mode: 'admin',
      username: 'viewer01',
      password: 'viewer-pass',
      ...captchaFields(),
    });
    expect(denied.status).toBe(401);
    const body = (await denied.json()) as { error?: string };
    expect(body.error).toBe('管理员账号或密码错误');
  });

  it('管理员登录后能看到最近访客和平台参数，响应里没有密钥原文', async () => {
    const password = process.env.ADMIN_PASSWORD || 'admin';
    const login = await post({ mode: 'admin', username: 'admin', password, ...captchaFields() });
    expect(login.status).toBe(200);
    const token = login.cookies.get(SESSION_COOKIE)?.value;
    expect(token).toBeTruthy();

    const smtpPass = 'smtp-secret-value';
    const prev = {
      host: process.env.SMTP_HOST,
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    };
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_USER = 'mailer';
    process.env.SMTP_PASS = smtpPass;
    const restore = (key: 'SMTP_HOST' | 'SMTP_USER' | 'SMTP_PASS', value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    try {
      const res = await GET(
        new Request('http://localhost/api/admin/overview', { headers: { cookie: cookieHeader(token!) } })
      );
      expect(res.status).toBe(200);
      const data = (await res.json()) as {
        visitors: { username: string; method: string; ip: string; device: string }[];
        stats: { today: number; last7Days: number; uniqueUsers7Days: number };
        platform: { email: boolean; proxySecret: string; passwordConfigured: boolean };
        accounts: { total: number };
      };
      const text = JSON.stringify(data);
      expect(text).not.toContain(smtpPass);
      expect(text).not.toContain('passwordHash');
      expect(data.platform).not.toHaveProperty('password');
      expect(data.platform.email).toBe(true);
      expect(['已配置', '未配置']).toContain(data.platform.proxySecret);
      expect(data.accounts.total).toBeGreaterThan(0);
      expect(data.visitors.some((v) => v.username === 'admin' && v.method === 'admin' && v.ip === '203.0.113.8')).toBe(
        true
      );
      expect(data.visitors.some((v) => v.device.includes('Windows') && v.device.includes('Chrome'))).toBe(true);
      expect(data.stats.today).toBeGreaterThan(0);
    } finally {
      restore('SMTP_HOST', prev.host);
      restore('SMTP_USER', prev.user);
      restore('SMTP_PASS', prev.pass);
    }
  });
});
