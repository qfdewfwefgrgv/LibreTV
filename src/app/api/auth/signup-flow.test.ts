import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-signup-'));
process.env.DATA_DIR = dir;

import { closeAccountDb, getAccountDb } from '@/lib/account-db';
import { createCaptcha } from '@/lib/captcha';
import { issueOtp } from '@/lib/otp';
import { findByContact } from '@/lib/users';
import { POST } from './route';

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
  const res = await POST(
    new Request('http://localhost/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  );
  const data = (await res.json()) as {
    success?: boolean;
    needsPassword?: boolean;
    setupToken?: string;
    error?: string;
    user?: { username?: string };
  };
  return { status: res.status, data };
}

describe('验证码登录的新用户设密', () => {
  const phone = '13700137000';

  it('新用户验证通过后不入库，并要求设置密码', async () => {
    const issued = issueOtp('sms', phone);
    const result = await post({ mode: 'code', channel: 'sms', target: phone, code: issued.code, ...captchaFields() });
    expect(result.status).toBe(200);
    expect(result.data.needsPassword).toBe(true);
    expect(result.data.setupToken).toBeTruthy();
    expect(result.data.user).toBeUndefined();
    expect(findByContact('sms', phone)).toBeNull();
  });

  it('密码不一致时不消耗设密凭证，改对后才写入手机号和密码', async () => {
    const issued = issueOtp('sms', phone);
    const first = await post({ mode: 'code', channel: 'sms', target: phone, code: issued.code, ...captchaFields() });
    const token = first.data.setupToken!;

    const mismatch = await post({ mode: 'setup', setupToken: token, password: 'secret-pass', confirm: 'nope' });
    expect(mismatch.status).toBe(400);
    expect(mismatch.data.error).toBe('两次输入的密码不一致');
    expect(findByContact('sms', phone)).toBeNull();

    const created = await post({ mode: 'setup', setupToken: token, password: 'secret-pass', confirm: 'secret-pass' });
    expect(created.status).toBe(200);
    expect(created.data.user?.username).toBeTruthy();

    const row = getAccountDb().prepare('SELECT phone FROM user_phones WHERE phone = ?').get(phone) as { phone: string };
    const stored = getAccountDb()
      .prepare(
        `SELECT u.password_hash FROM users u JOIN user_phones p ON p.user_id = u.id WHERE p.phone = ?`
      )
      .get(phone) as { password_hash: string };
    expect(row.phone).toBe(phone);
    expect(stored.password_hash).not.toContain('secret-pass');
  });

  it('同一手机号再次用验证码登录时直接进入，不再要求设置密码', async () => {
    const issued = issueOtp('sms', phone);
    const result = await post({ mode: 'code', channel: 'sms', target: phone, code: issued.code, ...captchaFields() });
    expect(result.status).toBe(200);
    expect(result.data.needsPassword).toBeUndefined();
    expect(result.data.user?.username).toBeTruthy();
  });
});
