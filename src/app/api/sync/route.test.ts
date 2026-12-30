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

  it('两台设备分别添加书签，离线删除同步后较旧的记录不会复活', async () => {
    const userId = 'bookmarks-two-devices';
    const firstDevice = cookieFor('user', userId);
    const secondDevice = cookieFor('user', userId);
    const now = Date.now();
    const first = {
      kind: 'bookmark', itemId: JSON.stringify(['catalog', 'series', 0, 0]),
      data: JSON.stringify({ title: '剧集', note: '开场' }), updatedAt: now,
    };
    const second = { ...first, itemId: JSON.stringify(['catalog', 'series', 0, 25]), updatedAt: now + 1 };
    expect((await push({ userId, changes: [first] }, firstDevice)).status).toBe(200);
    const merged = await (await push({ userId, changes: [second] }, secondDevice)).json();
    expect(merged.bookmarkSync).toBe(true);
    expect(merged.rows.map((row: { itemId: string }) => row.itemId)).toEqual([second.itemId, first.itemId]);

    const removed = { ...first, deleted: true, data: '', updatedAt: now + 2 };
    expect((await push({ userId, changes: [removed] }, firstDevice)).status).toBe(200);
    const restored = await (await push({ userId, changes: [first] }, secondDevice)).json();
    expect(restored.rows.find((row: { itemId: string }) => row.itemId === first.itemId)).toMatchObject({
      deleted: true, updatedAt: now + 2,
    });
    expect(restored.rows.find((row: { itemId: string }) => row.itemId === second.itemId)?.deleted).toBe(false);
  });

  it('写入时校验当前账号，长片源 ID 按原值保存，错误书签不会进入同步', async () => {
    const userId = 'bookmark-owner';
    const cookie = cookieFor('user', userId);
    const bookmark = {
      kind: 'bookmark', itemId: JSON.stringify(['source', 'id'.repeat(110), 2, 60]),
      data: JSON.stringify({ title: '影片', note: '片段' }), updatedAt: Date.now(),
    };
    const changes = [bookmark, { ...bookmark, itemId: 'invalid' }];
    expect((await push({ userId: 'another-account', changes }, cookie)).status).toBe(409);
    expect((await push({ changes }, cookie)).status).toBe(400);
    const result = await (await push({ userId, changes }, cookie)).json();
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      kind: bookmark.kind, itemId: bookmark.itemId, updatedAt: bookmark.updatedAt,
    });
    expect(JSON.parse(result.rows[0].data)).toEqual(JSON.parse(bookmark.data));

    const other = await (await push({ userId: 'another-account', changes: [] }, cookieFor('user', 'another-account'))).json();
    expect(other.rows).toEqual([]);
  });

  it('跨设备合并待看项目及排序，隔离账户并保留删除状态', async () => {
    const userId = 'watchlist-owner';
    const firstDevice = cookieFor('user', userId);
    const secondDevice = cookieFor('user', userId);
    const now = Date.now();
    const first = {
      kind: 'watchlist', itemId: JSON.stringify(['catalog', '01']),
      data: JSON.stringify({ title: '一', order: 0 }), updatedAt: now,
    };
    const second = {
      ...first, itemId: JSON.stringify(['catalog', '02']),
      data: JSON.stringify({ title: '二', order: -1024 }), updatedAt: now + 1,
    };
    expect((await push({ changes: [first] }, firstDevice)).status).toBe(400);
    expect((await push({ userId, changes: [first] }, firstDevice)).status).toBe(200);
    const merged = await (await push({ userId, changes: [second] }, secondDevice)).json();
    expect(merged.watchlistSync).toBe(true);
    expect(merged.rows.map((row: { itemId: string }) => row.itemId)).toEqual([second.itemId, first.itemId]);

    const changes = [
      { ...first, data: JSON.stringify({ title: '一', order: -2048 }), updatedAt: now + 2 },
      { ...second, deleted: true, updatedAt: now + 3 },
      { ...second, itemId: 'invalid', updatedAt: now + 4 },
    ];
    await push({ userId, changes }, firstDevice);
    const pulled = await (await push({ userId, changes: [second] }, secondDevice)).json();
    expect(pulled.rows).toEqual([
      expect.objectContaining({ itemId: second.itemId, deleted: true, data: '' }),
      expect.objectContaining({ itemId: first.itemId, deleted: false, data: changes[0].data }),
    ]);
    expect((await (await push({ userId: 'different-owner', changes: [] }, cookieFor('user', 'different-owner'))).json()).rows).toEqual([]);
  });
});
