import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { StoredRole, StoredUser } from './users';

// Vite 还没把 node:sqlite 当成内置模块，静态 import 会在测试里解析失败。
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
type AccountDatabase = InstanceType<typeof DatabaseSync>;

/**
 * 账号库（服务端 SQLite，文件在 DATA_DIR/accounts.sqlite）。
 * 密码只存 scrypt 哈希。邮箱和手机号各自一张表，便于按联系方式查询：
 * - users：账号与密码
 * - user_emails：已验证邮箱
 * - user_phones：已验证手机号
 * - user_oauth：微信 / QQ 的 openid
 * 首次打开时，若旁边还有旧的 users.json，会导入一次。
 */

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  salt: string;
  role: StoredRole;
  created_at: number;
  email: string | null;
  phone: string | null;
}

const USER_SELECT = `
  SELECT u.id, u.username, u.password_hash, u.salt, u.role, u.created_at,
         e.email AS email, p.phone AS phone
  FROM users u
  LEFT JOIN user_emails e ON e.user_id = u.id
  LEFT JOIN user_phones p ON p.user_id = u.id
`;

let db: AccountDatabase | null = null;
let openedPath: string | null = null;

function dataDir(): string {
  return process.env.DATA_DIR || path.join(process.cwd(), 'data');
}

function dbPath(): string {
  return path.join(dataDir(), 'accounts.sqlite');
}

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function normalizePhone(raw: string): string {
  return raw.replace(/[\s-]/g, '').replace(/^\+?86/, '');
}

function rowToUser(row: UserRow): StoredUser {
  return {
    id: row.id,
    username: row.username,
    email: row.email || undefined,
    phone: row.phone || undefined,
    passwordHash: row.password_hash,
    salt: row.salt,
    role: row.role,
    createdAt: row.created_at,
  };
}

function createSchema(database: AccountDatabase) {
  database.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      role TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_emails (
      email TEXT PRIMARY KEY COLLATE NOCASE,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
      verified_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_phones (
      phone TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
      verified_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS visits (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      role TEXT NOT NULL,
      method TEXT NOT NULL,
      ip TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS visits_created_at ON visits(created_at);
    CREATE TABLE IF NOT EXISTS scan_tickets (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      sub TEXT,
      username TEXT,
      role TEXT,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_oauth (
      provider TEXT NOT NULL,
      openid TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL,
      PRIMARY KEY (provider, openid)
    );
  `);
  // 旧库升级：访客记录新增设备信息列，不重建表、不丢历史数据。
  const visitColumns = database.prepare('PRAGMA table_info(visits)').all() as { name: string }[];
  if (!visitColumns.some((column) => column.name === 'device')) {
    database.exec("ALTER TABLE visits ADD COLUMN device TEXT NOT NULL DEFAULT ''");
  }
}

function importUsersJson(database: AccountDatabase) {
  const file = path.join(dataDir(), 'users.json');
  let parsed: StoredUser[] = [];
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const data = JSON.parse(raw) as StoredUser[];
    parsed = Array.isArray(data) ? data : [];
  } catch {
    return;
  }
  const insertUser = database.prepare(
    `INSERT OR IGNORE INTO users (id, username, password_hash, salt, role, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertEmail = database.prepare(
    `INSERT OR IGNORE INTO user_emails (email, user_id, verified_at, created_at)
     VALUES (?, ?, ?, ?)`
  );
  const insertPhone = database.prepare(
    `INSERT OR IGNORE INTO user_phones (phone, user_id, verified_at, created_at)
     VALUES (?, ?, ?, ?)`
  );
  database.exec('BEGIN');
  try {
    for (const user of parsed) {
      if (!user?.id || !user.username || !user.passwordHash || !user.salt || !user.role) continue;
      const createdAt = user.createdAt || Date.now();
      try {
        insertUser.run(user.id, user.username, user.passwordHash, user.salt, user.role, createdAt);
        if (user.email) insertEmail.run(normalizeEmail(user.email), user.id, createdAt, createdAt);
        if (user.phone) {
          const phone = normalizePhone(user.phone);
          if (phone) insertPhone.run(phone, user.id, createdAt, createdAt);
        }
      } catch {
        // 单条旧数据冲突时跳过，不影响其余账号
      }
    }
    database.exec('COMMIT');
  } catch (err) {
    database.exec('ROLLBACK');
    throw err;
  }
}

function userVersion(database: AccountDatabase): number {
  const row = database.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined;
  return Number(row?.user_version ?? 0);
}

export function getAccountDb(): AccountDatabase {
  const file = dbPath();
  if (db && openedPath === file) return db;
  if (db) db.close();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const database = new DatabaseSync(file);
  database.exec('PRAGMA journal_mode = WAL');
  createSchema(database);
  if (userVersion(database) < 1) {
    importUsersJson(database);
    database.exec('PRAGMA user_version = 1');
  }
  db = database;
  openedPath = file;
  return database;
}

/** 测试切换 DATA_DIR 时关掉旧连接 */
export function closeAccountDb() {
  if (db) db.close();
  db = null;
  openedPath = null;
}

export function listStoredUsers(): StoredUser[] {
  const rows = getAccountDb().prepare(`${USER_SELECT} ORDER BY u.created_at ASC`).all() as unknown as UserRow[];
  return rows.map(rowToUser);
}

export function getUserById(id: string): StoredUser | null {
  const row = getAccountDb().prepare(`${USER_SELECT} WHERE u.id = ?`).get(id) as UserRow | undefined;
  return row ? rowToUser(row) : null;
}

export function getUserByUsername(username: string): StoredUser | null {
  const row = getAccountDb()
    .prepare(`${USER_SELECT} WHERE u.username = ? COLLATE NOCASE`)
    .get(username.trim()) as UserRow | undefined;
  return row ? rowToUser(row) : null;
}

export function getUserByEmail(email: string): StoredUser | null {
  const value = normalizeEmail(email);
  if (!value) return null;
  const row = getAccountDb().prepare(`${USER_SELECT} WHERE e.email = ? COLLATE NOCASE`).get(value) as UserRow | undefined;
  return row ? rowToUser(row) : null;
}

export function getOAuthUser(provider: string, openid: string): StoredUser | null {
  const row = getAccountDb()
    .prepare(
      `${USER_SELECT} INNER JOIN user_oauth o ON o.user_id = u.id WHERE o.provider = ? AND o.openid = ?`
    )
    .get(provider, openid) as UserRow | undefined;
  return row ? rowToUser(row) : null;
}

export function linkOAuth(provider: string, openid: string, userId: string) {
  getAccountDb()
    .prepare('INSERT INTO user_oauth (provider, openid, user_id, created_at) VALUES (?, ?, ?, ?)')
    .run(provider, openid, userId, Date.now());
}

export function getUserByPhone(phone: string): StoredUser | null {
  const value = normalizePhone(phone);
  if (!value) return null;
  const row = getAccountDb().prepare(`${USER_SELECT} WHERE p.phone = ?`).get(value) as UserRow | undefined;
  return row ? rowToUser(row) : null;
}

export function insertUser(user: StoredUser) {
  const database = getAccountDb();
  const insertAccount = database.prepare(
    `INSERT INTO users (id, username, password_hash, salt, role, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertEmail = database.prepare(
    `INSERT INTO user_emails (email, user_id, verified_at, created_at)
     VALUES (?, ?, ?, ?)`
  );
  const insertPhone = database.prepare(
    `INSERT INTO user_phones (phone, user_id, verified_at, created_at)
     VALUES (?, ?, ?, ?)`
  );
  database.exec('BEGIN');
  try {
    insertAccount.run(user.id, user.username, user.passwordHash, user.salt, user.role, user.createdAt);
    if (user.email) insertEmail.run(normalizeEmail(user.email), user.id, user.createdAt, user.createdAt);
    if (user.phone) insertPhone.run(normalizePhone(user.phone), user.id, user.createdAt, user.createdAt);
    database.exec('COMMIT');
  } catch (err) {
    database.exec('ROLLBACK');
    throw err;
  }
}

export function updateUserRole(id: string, role: StoredRole) {
  getAccountDb().prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
}

/** 重置内置账号密码（只在没有显式配置环境变量时使用） */
export function updateUserPassword(id: string, passwordHash: string, salt?: string) {
  const database = getAccountDb();
  if (salt) {
    database.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').run(passwordHash, salt, id);
  } else {
    database.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
  }
}

export interface VisitRow {
  id: string;
  username: string;
  role: string;
  method: string;
  ip: string;
  device: string;
  createdAt: number;
}

const MAX_VISITS = 300;

/** 登录成功记一条。只给管理员查看，失败不影响登录本身。 */
export function recordVisit(input: {
  username: string;
  role: string;
  method: string;
  ip: string;
  device?: string;
}) {
  const database = getAccountDb();
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  database
    .prepare('INSERT INTO visits (id, username, role, method, ip, device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(
      id,
      input.username.slice(0, 40),
      input.role,
      input.method,
      input.ip.slice(0, 64),
      (input.device || '未知设备').slice(0, 120),
      Date.now()
    );
  database
    .prepare(
      `DELETE FROM visits WHERE id NOT IN (
         SELECT id FROM visits ORDER BY created_at DESC LIMIT ?
       )`
    )
    .run(MAX_VISITS);
}

export function listRecentVisits(limit = 40): VisitRow[] {
  const rows = getAccountDb()
    .prepare(
      `SELECT id, username, role, method, ip, device, created_at AS createdAt
       FROM visits ORDER BY created_at DESC LIMIT ?`
    )
    .all(limit) as unknown as VisitRow[];
  return rows;
}

/** 管理员面板用：把最近 300 条登录记录聚合成可读指标。 */
export function visitStats(): {
  today: number;
  last7Days: number;
  uniqueUsers7Days: number;
  topMethods: { name: string; count: number }[];
  topDevices: { name: string; count: number }[];
} {
  const rows = listRecentVisits(MAX_VISITS);
  const now = Date.now();
  const startToday = new Date(new Date(now).setHours(0, 0, 0, 0)).getTime();
  const start7 = now - 7 * 24 * 60 * 60 * 1000;
  const week = rows.filter((row) => row.createdAt >= start7);
  const countBy = (values: string[]) =>
    Object.entries(
      values.reduce<Record<string, number>>((acc, value) => {
        acc[value] = (acc[value] || 0) + 1;
        return acc;
      }, {})
    )
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  return {
    today: rows.filter((row) => row.createdAt >= startToday).length,
    last7Days: week.length,
    uniqueUsers7Days: new Set(week.map((row) => row.username)).size,
    topMethods: countBy(week.map((row) => row.method)),
    topDevices: countBy(week.map((row) => row.device || '未知设备')),
  };
}

export function accountCounts(): {
  total: number;
  emails: number;
  phones: number;
  roles: { role: string; count: number }[];
} {
  const database = getAccountDb();
  const total = (database.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  const emails = (database.prepare('SELECT COUNT(*) AS n FROM user_emails').get() as { n: number }).n;
  const phones = (database.prepare('SELECT COUNT(*) AS n FROM user_phones').get() as { n: number }).n;
  const roles = database.prepare('SELECT role, COUNT(*) AS count FROM users GROUP BY role').all() as {
    role: string;
    count: number;
  }[];
  return { total, emails, phones, roles };
}
