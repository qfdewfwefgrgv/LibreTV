import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-provider-'));
process.env.DATA_DIR = dir;

import { SESSION_COOKIE } from '@/lib/auth';
import { closeAccountDb } from '@/lib/account-db';
import { findByUsername } from '@/lib/users';
import { POST } from './route';

afterAll(() => {
  closeAccountDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

function call(body: unknown, headers?: HeadersInit) {
  return POST(
    new Request('http://localhost/api/auth/provider', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  );
}

describe('微信 / QQ 一键登录', () => {
  it('跨站请求不能登录', async () => {
    const res = await call({ provider: 'wechat' }, { 'sec-fetch-site': 'cross-site' });
    expect(res.status).toBe(403);
  });

  it('没配开放平台时，点一次就登录，同一台设备再次点击还是这个账号', async () => {
    const first = await call({ provider: 'wechat' });
    expect(first.status).toBe(200);
    const created = (await first.json()) as { user?: { username: string; role: string } };
    expect(created.user?.username).toBe('微信用户');
    expect(created.user?.role).toBe('user');
    expect(first.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
    const bind = first.cookies.get('ltv_bind_wechat')?.value;
    expect(bind).toBeTruthy();
    expect(JSON.stringify(created)).not.toContain('password');

    const second = await call({ provider: 'wechat' }, { cookie: `ltv_bind_wechat=${bind}` });
    const again = (await second.json()) as { user?: { username: string } };
    expect(again.user?.username).toBe('微信用户');
    expect(findByUsername('微信用户')?.id).toBeTruthy();

    const qq = await call({ provider: 'qq' });
    const qqBody = (await qq.json()) as { user?: { username: string } };
    expect(qq.status).toBe(200);
    expect(qqBody.user?.username).toBe('QQ用户');
    expect(qq.cookies.get('ltv_bind_qq')?.value).toBeTruthy();
  });

  it('不认识的登录方式直接拒绝', async () => {
    const res = await call({ provider: 'sms' });
    expect(res.status).toBe(400);
  });
});
