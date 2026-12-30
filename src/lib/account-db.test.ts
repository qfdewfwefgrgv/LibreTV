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

import { closeAccountDb, getAccountDb, listUserSync, mergeUserSync, userSyncCounts } from './account-db';
import { findByContact, registerVerifiedContact, verifyCredentials } from './users';
import type { SyncChange } from './sync-types';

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
      'diagnostic_reports',
      'scan_tickets',
      'user_emails',
      'user_oauth',
      'user_phones',
      'user_sync',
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

describe('账号云同步', () => {
  const user = 'sync-user-1';

  it('首次提交后返回全部记录；同一条记录以 updatedAt 大者为准（LWW）', () => {
    const first = mergeUserSync(user, [
      { kind: 'favorite', itemId: 'src_100', data: JSON.stringify({ title: '旧标题' }), updatedAt: 1000 },
      { kind: 'history', itemId: 'src_100', data: JSON.stringify({ title: '历史' }), updatedAt: 1000 },
    ]);
    expect(first).toHaveLength(2);
    expect(listUserSync(user).map((r) => `${r.kind}:${r.itemId}`)).toEqual(['favorite:src_100', 'history:src_100']);

    // 较旧时间戳不能覆盖
    const stale = mergeUserSync(user, [
      { kind: 'favorite', itemId: 'src_100', data: JSON.stringify({ title: '更旧' }), updatedAt: 500 },
    ]);
    expect(JSON.parse(stale.find((r) => r.kind === 'favorite')!.data).title).toBe('旧标题');

    // 较新时间戳覆盖
    const newer = mergeUserSync(user, [
      { kind: 'favorite', itemId: 'src_100', data: JSON.stringify({ title: '新标题' }), updatedAt: 2000 },
    ]);
    expect(JSON.parse(newer.find((r) => r.kind === 'favorite')!.data).title).toBe('新标题');
  });

  it('删除墓碑优先于旧记录，且较新的记录可以复活同一条目', () => {
    // 用接近当前的时间戳：墓碑有 60 天保留期，用 1970 年的小数字会被当成过期墓碑清掉
    const base = Date.now() - 60_000;
    mergeUserSync(user, [{ kind: 'history', itemId: 'src_200', data: '{"title":"x"}', updatedAt: base + 3000 }]);
    const deleted = mergeUserSync(user, [
      { kind: 'history', itemId: 'src_200', data: '', updatedAt: base + 4000, deleted: true },
    ]);
    const row = deleted.find((r) => r.kind === 'history' && r.itemId === 'src_200');
    expect(row?.deleted).toBe(true);
    expect(row?.data).toBe('');

    // 删除后又有更新的记录写入（另一台设备重新观看）→ 复活
    const revived = mergeUserSync(user, [
      { kind: 'history', itemId: 'src_200', data: '{"title":"又看了"}', updatedAt: base + 5000 },
    ]);
    const row2 = revived.find((r) => r.kind === 'history' && r.itemId === 'src_200');
    expect(row2?.deleted).toBe(false);
    expect(JSON.parse(row2!.data).title).toBe('又看了');
  });

  it('按类型裁剪：历史最多保留 100 条最新记录，设置只保留 1 条', () => {
    const changes: SyncChange[] = Array.from({ length: 130 }, (_, i) => ({
      kind: 'history' as const,
      itemId: `h_${i}`,
      data: JSON.stringify({ i }),
      updatedAt: 10_000 + i,
    }));
    changes.push({ kind: 'settings' as const, itemId: 'app', data: '{"adFilter":true}', updatedAt: 20_000 });
    changes.push({ kind: 'settings' as const, itemId: 'app', data: '{"adFilter":false}', updatedAt: 21_000 });
    const rows = mergeUserSync('sync-user-limit', changes);
    const history = rows.filter((r) => r.kind === 'history');
    expect(history).toHaveLength(100);
    // 保留的是 updatedAt 最大的 100 条（h_30 ~ h_129）
    expect(history.some((r) => r.itemId === 'h_129')).toBe(true);
    expect(history.some((r) => r.itemId === 'h_0')).toBe(false);
    expect(rows.filter((r) => r.kind === 'settings')).toHaveLength(1);
    expect(JSON.parse(rows.find((r) => r.kind === 'settings')!.data).adFilter).toBe(false);
  });

  it('无效类型/空 itemId/非法时间戳会被忽略，不同账号互不干扰', () => {
    const rows = mergeUserSync(user, [
      { kind: 'nope' as never, itemId: 'x', data: '', updatedAt: 1 },
      { kind: 'history', itemId: '', data: '', updatedAt: 1 },
      { kind: 'history', itemId: 'bad-ts', data: '', updatedAt: Number.NaN },
    ]);
    expect(rows.some((r) => r.itemId === 'x' || r.itemId === 'bad-ts')).toBe(false);

    mergeUserSync('sync-user-2', [{ kind: 'history', itemId: 'other', data: '{}', updatedAt: 9999 }]);
    expect(listUserSync('sync-user-2').some((r) => r.itemId === 'other')).toBe(true);
    expect(listUserSync(user).some((r) => r.itemId === 'other')).toBe(false);
    expect(userSyncCounts(user).favorite).toBeGreaterThan(0);
  });
});
