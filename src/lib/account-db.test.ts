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
      passwordHash: 'abc',
      salt: 'salt',
      role: 'user',
      createdAt: 10,
    },
  ])
);

import { closeAccountDb, getAccountDb } from './account-db';
import { findByContact, registerVerifiedContact, verifyCredentials } from './users';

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
