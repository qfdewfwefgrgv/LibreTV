import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-sync-route-'));
process.env.DATA_DIR = dir;

import { closeAccountDb } from '@/lib/account-db';
import { SESSION_COOKIE, signSessionFor } from '@/lib/auth';
import { GET, POST } from './route';

function cookieFor(role: 'user' | 'guest', sub = 'sync-route-user') {
  const { token } = signSessionFor({ sub, username: 'tester', role });
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}`;
}

function push(body: unknown, cookie?: string) {
  return POST(
    new Request('http://localhost/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );
}

beforeAll(() => {
  process.env.PASSWORD = 'sync-test-password';
  process.env.PROXY_SECRET = 'sync-test-secret';
});

afterAll(() => {
  closeAccountDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('/api/sync', () => {
  it('未登录返回 401，访客身份返回 403', async () => {
    expect((await GET(new Request('http://localhost/api/sync'))).status).toBe(401);
    expect((await push({ changes: [] })).status).toBe(401);

    const guest = cookieFor('guest', 'guest');
    const res = await GET(new Request('http://localhost/api/sync', { headers: { cookie: guest } }));
    expect(res.status).toBe(403);
    const guestPush = await push({ changes: [] }, guest);
    expect(guestPush.status).toBe(403);
  });

  it('请求体不是合法 JSON 时返回 400', async () => {
    const res = await push('{bad-json', cookieFor('user'));
    expect(res.status).toBe(400);
  });

  it('拒绝跨站 POST 与超过 2MB 的超大同步请求', async () => {
    const cookie = cookieFor('user');
    const crossSite = await POST(
      new Request('http://localhost/api/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Sec-Fetch-Site': 'cross-site',
          cookie,
        },
        body: JSON.stringify({ changes: [] }),
      })
    );
    expect(crossSite.status).toBe(403);

    const huge = await push({ changes: [{ kind: 'history', itemId: 'big', data: 'x'.repeat(2 * 1024 * 1024 + 100), updatedAt: Date.now() }] }, cookie);
    expect(huge.status).toBe(413);
  });

  it('POST 提交记录后 GET 能读回，且忽略非法字段', async () => {
    const cookie = cookieFor('user');
    const now = Date.now();
    const res = await push(
      {
        changes: [
          { kind: 'favorite', itemId: 'src_1', data: JSON.stringify({ title: '剧' }), updatedAt: now },
          { kind: 'history', itemId: 'src_2', data: JSON.stringify({ title: '历史' }), updatedAt: now },
          { kind: 'bogus', itemId: 'x', data: '', updatedAt: now },
          { kind: 'history', itemId: '', data: '', updatedAt: now },
        ],
      },
      cookie
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { success: boolean; rows: { kind: string; itemId: string }[] };
    expect(body.success).toBe(true);
    expect(body.rows.map((r) => `${r.kind}:${r.itemId}`).sort()).toEqual(['favorite:src_1', 'history:src_2']);

    const getRes = await GET(new Request('http://localhost/api/sync', { headers: { cookie } }));
    const getBody = (await getRes.json()) as { success: boolean; rows: { kind: string; itemId: string }[] };
    expect(getBody.rows).toHaveLength(2);
  });
});
