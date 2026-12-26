import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-scan-'));
process.env.DATA_DIR = dir;

import { SESSION_COOKIE, signSessionFor } from '@/lib/auth';
import { closeAccountDb } from '@/lib/account-db';
import { registerUser } from '@/lib/users';
import { POST as confirm } from './confirm/route';
import { GET, POST } from './route';

afterAll(() => {
  closeAccountDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function create(provider: 'wechat' | 'qq', headers?: HeadersInit) {
  const res = await POST(
    new Request('http://localhost/api/auth/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ provider }),
    })
  );
  const data = (await res.json()) as { ticket?: string; pollSecret?: string; url?: string; image?: string; error?: string };
  return { status: res.status, data };
}

describe('站内扫码登录', () => {
  it('跨站请求不能申请二维码', async () => {
    const res = await create('wechat', { 'sec-fetch-site': 'cross-site' });
    expect(res.status).toBe(403);
  });

  it('手机确认后，电脑轮询拿到同一个账号，凭证不能再用', async () => {
    const created = await create('wechat');
    expect(created.status).toBe(200);
    expect(created.data.image?.startsWith('data:image/svg+xml')).toBe(true);
    expect(created.data.url).toContain(`/login/scan?ticket=${created.data.ticket}`);

    const qq = await create('qq');
    expect(qq.status).toBe(200);
    expect(qq.data.url).toContain(`/login/qq-scan?ticket=${qq.data.ticket}`);
    expect(qq.data.url).not.toContain(qq.data.pollSecret || 'missing-secret');

    expect(created.data.url).not.toContain(created.data.pollSecret || 'missing-secret');
    const stolen = await GET(new Request(`http://localhost/api/auth/scan?ticket=${created.data.ticket}`));
    expect(stolen.status).toBe(403);

    const waiting = await GET(
      new Request(`http://localhost/api/auth/scan?ticket=${created.data.ticket}&poll=${created.data.pollSecret}`)
    );
    expect(((await waiting.json()) as { status: string }).status).toBe('pending');

    const denied = await confirm(
      new Request('http://localhost/api/auth/scan/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket: created.data.ticket }),
      })
    );
    expect(denied.status).toBe(401);

    const user = registerUser('scanner', 'scanner-pass').user!;
    const cookie = `${SESSION_COOKIE}=${signSessionFor({ sub: user.id, username: user.username, role: 'user' }).token}`;
    const ok = await confirm(
      new Request('http://localhost/api/auth/scan/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify({ ticket: created.data.ticket }),
      })
    );
    expect(ok.status).toBe(200);

    const done = await GET(
      new Request(`http://localhost/api/auth/scan?ticket=${created.data.ticket}&poll=${created.data.pollSecret}`)
    );
    const body = (await done.json()) as { status: string; user?: { username: string } };
    expect(done.status).toBe(200);
    expect(body.status).toBe('confirmed');
    expect(body.user?.username).toBe('scanner');
    expect(done.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();

    const again = await GET(
      new Request(`http://localhost/api/auth/scan?ticket=${created.data.ticket}&poll=${created.data.pollSecret}`)
    );
    expect(again.status).toBe(403);
  });
});
