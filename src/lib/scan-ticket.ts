import crypto from 'node:crypto';
import type { SessionIdentity } from './auth';
import { getAccountDb } from './account-db';

/**
 * 站内扫码登录凭证，存在账号库里。
 * 申请二维码和手机确认是两个接口，内存 Map 在开发模式里会变成两份，对不上。
 * 凭证两分钟有效，确认后只能领取一次。
 */

const TTL_MS = 2 * 60 * 1000;

export type ScanProvider = 'wechat' | 'qq';

interface TicketRow {
  id: string;
  provider: ScanProvider;
  sub: string | null;
  username: string | null;
  role: SessionIdentity['role'] | null;
  expires_at: number;
}

function db() {
  const database = getAccountDb();
  database.exec(`
    CREATE TABLE IF NOT EXISTS scan_tickets (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      sub TEXT,
      username TEXT,
      role TEXT,
      expires_at INTEGER NOT NULL
    );
  `);
  return database;
}

export function issueScanTicket(provider: ScanProvider): string {
  const database = db();
  database.prepare('DELETE FROM scan_tickets WHERE expires_at < ?').run(Date.now());
  const id = crypto.randomBytes(24).toString('base64url');
  database.prepare('INSERT INTO scan_tickets (id, provider, expires_at) VALUES (?, ?, ?)').run(id, provider, Date.now() + TTL_MS);
  return id;
}

export function readScanTicket(id: string | undefined): { provider: ScanProvider; confirmed: boolean } | null {
  const key = String(id || '').trim();
  if (!key) return null;
  const row = db().prepare('SELECT provider, sub, expires_at FROM scan_tickets WHERE id = ?').get(key) as
    | Pick<TicketRow, 'provider' | 'sub' | 'expires_at'>
    | undefined;
  if (!row || row.expires_at < Date.now()) return null;
  return { provider: row.provider, confirmed: Boolean(row.sub) };
}

/** 手机确认：把当前登录身份写进凭证，电脑端再来领取 */
export function confirmScanTicket(id: string | undefined, identity: SessionIdentity): boolean {
  const key = String(id || '').trim();
  if (!key) return false;
  const result = db()
    .prepare(
      `UPDATE scan_tickets
       SET sub = ?, username = ?, role = ?
       WHERE id = ? AND sub IS NULL AND expires_at >= ?`
    )
    .run(identity.sub, identity.username, identity.role, key, Date.now());
  return result.changes > 0;
}

/** 电脑端领取。成功后凭证作废，不能重复登录。 */
export function takeScanTicket(id: string | undefined): { provider: ScanProvider; identity: SessionIdentity } | null {
  const key = String(id || '').trim();
  if (!key) return null;
  const database = db();
  const row = database.prepare('SELECT * FROM scan_tickets WHERE id = ?').get(key) as TicketRow | undefined;
  if (!row || row.expires_at < Date.now() || !row.sub || !row.username || !row.role) return null;
  database.prepare('DELETE FROM scan_tickets WHERE id = ?').run(key);
  return { provider: row.provider, identity: { sub: row.sub, username: row.username, role: row.role } };
}
