import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-users-sec-'));
process.env.DATA_DIR = dir;

import { closeAccountDb, updateUserRole } from '@/lib/account-db';
import { SESSION_COOKIE, signSessionFor } from '@/lib/auth';
import { ensureAdmin, registerUser, toIdentity } from '@/lib/users';
import { GET } from './route';
import { PATCH } from './[id]/route';

afterAll(() => {
  closeAccountDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('用户管理接口权限校验（以数据库最新角色为准）', () => {
  it('被降级的管理员持旧 Cookie 不能再调用 GET /api/users 或 PATCH /api/users/[id]', async () => {
    const { user: promoted } = registerUser('former-admin', 'pass-1234');
    const { user: target } = registerUser('target-user', 'pass-1234');
    if (!promoted || !target) throw new Error('未能创建测试账号');

    // 先签发一张角色为 admin 的旧会话 Cookie，再在数据库中将其降回普通用户
    updateUserRole(promoted.id, 'admin');
    const staleAdminCookie = `${SESSION_COOKIE}=${signSessionFor({
      sub: promoted.id,
      username: promoted.username,
      role: 'admin',
    }).token}`;
    updateUserRole(promoted.id, 'user');

    const listRes = await GET(
      new Request('http://localhost/api/users', { headers: { cookie: staleAdminCookie } })
    );
    expect(listRes.status).toBe(403);

    const patchRes = await PATCH(
      new Request(`http://localhost/api/users/${target.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: staleAdminCookie },
        body: JSON.stringify({ role: 'admin' }),
      }),
      { params: Promise.resolve({ id: target.id }) }
    );
    expect(patchRes.status).toBe(403);
  });

  it('数据库中不存在的账号即使持有签名 admin Cookie 也会被拒绝', async () => {
    const ghostCookie = `${SESSION_COOKIE}=${signSessionFor({
      sub: 'deleted-admin-id',
      username: 'ghost',
      role: 'admin',
    }).token}`;

    const listRes = await GET(new Request('http://localhost/api/users', { headers: { cookie: ghostCookie } }));
    expect(listRes.status).toBe(403);

    const { user: target } = registerUser('target-user-2', 'pass-1234');
    const patchRes = await PATCH(
      new Request(`http://localhost/api/users/${target!.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: ghostCookie },
        body: JSON.stringify({ role: 'admin' }),
      }),
      { params: Promise.resolve({ id: target!.id }) }
    );
    expect(patchRes.status).toBe(403);
  });

  it('跨站 PATCH 请求被拒绝，合法管理员同站操作仍正常通过', async () => {
    const admin = ensureAdmin();
    if (!admin) throw new Error('缺少管理员账号');
    const adminCookie = `${SESSION_COOKIE}=${signSessionFor(toIdentity(admin)).token}`;
    const { user: target } = registerUser('target-user-3', 'pass-1234');

    const crossSite = await PATCH(
      new Request(`http://localhost/api/users/${target!.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          cookie: adminCookie,
          'sec-fetch-site': 'cross-site',
        },
        body: JSON.stringify({ role: 'admin' }),
      }),
      { params: Promise.resolve({ id: target!.id }) }
    );
    expect(crossSite.status).toBe(403);

    const listOk = await GET(new Request('http://localhost/api/users', { headers: { cookie: adminCookie } }));
    expect(listOk.status).toBe(200);

    const patchOk = await PATCH(
      new Request(`http://localhost/api/users/${target!.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({ role: 'admin' }),
      }),
      { params: Promise.resolve({ id: target!.id }) }
    );
    expect(patchOk.status).toBe(200);
  });
});
