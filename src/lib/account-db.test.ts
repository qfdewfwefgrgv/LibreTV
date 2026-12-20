import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-accounts-'));
process.env.DATA_DIR = dir;

fs.writeFileSync(
  path.join(dir, 'users.json'),
  JSON.stringify([
    {
      id: 'legacy-1',
      username: 'legacy',
      email: 'Legacy@Example.com',
      phone: '+86 139-0000-1111',
      qqOpenId: 'legacy-qq-openid',
      passwordHash: 'abc',
      salt: 'salt',
      role: 'user',
      createdAt: 10,
    },
  ])
);

import { closeAccountDb, getAccountDb } from './account-db';
import { ensureQQUser, findByContact, findByQQOpenId, registerVerifiedContact, verifyCredentials } from './users';

afterAll(() => {
  closeAccountDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('账号库', () => {
  it('分成账号表和访客表，并导入旧的 users.json', () => {
    const database = getAccountDb();
    const tables = database
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
      .all() as { name: string }[];
    expect(tables.map((t) => t.name)).toEqual([
      'scan_tickets',
      'user_emails',
      'user_oauth',
      'user_phones',
      'users',
      'visits',
    ]);

    const email = database.prepare('SELECT email, user_id FROM user_emails').get() as {
      email: string;
      user_id: string;
    };
    const phone = database.prepare('SELECT phone, user_id FROM user_phones').get() as {
      phone: string;
      user_id: string;
    };
    expect(email).toEqual({ email: 'legacy@example.com', user_id: 'legacy-1' });
    expect(phone).toEqual({ phone: '13900001111', user_id: 'legacy-1' });
    expect(findByContact('sms', '13900001111')?.username).toBe('legacy');
    expect(findByQQOpenId('legacy-qq-openid')?.id).toBe('legacy-1');
  });

  it('将 QQ OpenID 存在独立表中，并复用已绑定账号', () => {
    const first = ensureQQUser('new-qq-openid', 'QQ 用户');
    const again = ensureQQUser('new-qq-openid', '另一个昵称');
    const row = getAccountDb()
      .prepare('SELECT provider, openid, user_id FROM user_oauth WHERE provider = ? AND openid = ?')
      .get('qq', 'new-qq-openid') as { provider: string; openid: string; user_id: string };

    expect(again.id).toBe(first.id);
    expect(row).toEqual({ provider: 'qq', openid: 'new-qq-openid', user_id: first.id });
  });

  it('将旧版账号库升级时补导入 users.json 中的 QQ 绑定', () => {
    const database = getAccountDb();
    database.prepare('DELETE FROM user_oauth WHERE provider = ? AND openid = ?').run('qq', 'legacy-qq-openid');
    database.exec('PRAGMA user_version = 1');
    closeAccountDb();

    expect(findByQQOpenId('legacy-qq-openid')?.id).toBe('legacy-1');
  });

  it('新用户设密后，手机号、邮箱和密码哈希分别落在对应的表里', () => {
    const phone = registerVerifiedContact('sms', '13800138000', 'secret-pass');
    expect(phone.error).toBeUndefined();
    expect(phone.user?.phone).toBe('13800138000');

    const email = registerVerifiedContact('email', 'new@example.com', 'mail-pass-1');
    expect(email.user?.email).toBe('new@example.com');

    const database = getAccountDb();
    const phoneRow = database.prepare('SELECT phone FROM user_phones WHERE phone = ?').get('13800138000') as {
      phone: string;
    };
    const emailRow = database.prepare('SELECT email FROM user_emails WHERE email = ?').get('new@example.com') as {
      email: string;
    };
    const hash = database.prepare('SELECT password_hash FROM users WHERE id = ?').get(phone.user!.id) as {
      password_hash: string;
    };
    expect(phoneRow.phone).toBe('13800138000');
    expect(emailRow.email).toBe('new@example.com');
    expect(hash.password_hash).not.toBe('secret-pass');
    expect(verifyCredentials('13800138000', 'secret-pass')?.id).toBe(phone.user!.id);
    expect(verifyCredentials('new@example.com', 'mail-pass-1')?.id).toBe(email.user!.id);
  });

  it('同一个手机号再次注册会被拒绝，库里仍然只有一条', () => {
    const again = registerVerifiedContact('sms', '13800138000', 'another-pass');
    expect(again.user).toBeUndefined();
    expect(again.error).toBe('该手机号已注册');
    const count = getAccountDb().prepare('SELECT COUNT(*) AS n FROM user_phones WHERE phone = ?').get('13800138000') as {
      n: number;
    };
    expect(count.n).toBe(1);
  });
});
