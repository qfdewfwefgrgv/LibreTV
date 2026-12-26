import crypto from 'node:crypto';
import {
  getOAuthUser,
  getUserByEmail,
  getUserById,
  getUserByPhone,
  getUserByUsername,
  insertUser,
  linkOAuth,
  listStoredUsers,
  updateUserPassword,
  updateUserRole,
} from './account-db';

/**
 * 用户账号（服务端，仅 Node runtime）：
 * - 账号、邮箱、手机号分表存在 DATA_DIR/accounts.sqlite，Docker 把 /app/data 挂成卷；
 * - 密码用 scrypt + 随机盐哈希，库里不出现明文；
 * - 内置开发者账号 developer，密码取 DEV_PASSWORD（默认 libretv-dev）。
 */

export type Role = 'guest' | 'user' | 'admin' | 'developer';
export type StoredRole = Exclude<Role, 'guest'>;

export interface StoredUser {
  id: string;
  username: string;
  /** 邮箱登录绑定（可选） */
  email?: string;
  /** 手机号登录绑定（可选） */
  phone?: string;
  passwordHash: string;
  salt: string;
  role: StoredRole;
  createdAt: number;
}

export interface PublicUser {
  id: string;
  username: string;
  email?: string;
  phone?: string;
  role: StoredRole;
  createdAt: number;
}

const DEV_USERNAME = process.env.DEV_USERNAME || 'developer';
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function isUniqueConstraint(err: unknown, table: string): boolean {
  return err instanceof Error && err.message.includes('UNIQUE') && err.message.includes(table);
}

/** 内置开发者账号：生产环境需显式配置 DEV_PASSWORD 才自动创建，避免使用默认弱口令 */
export function ensureDeveloper(): StoredUser | null {
  const existing = getUserByUsername(DEV_USERNAME);
  const configuredPassword = process.env.DEV_PASSWORD?.trim();
  if (existing) {
    if (existing.role !== 'developer') {
      updateUserRole(existing.id, 'developer');
      existing.role = 'developer';
    }
    return existing;
  }
  if (process.env.NODE_ENV === 'production' && !configuredPassword) {
    return null;
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const password = configuredPassword || 'libretv-dev';
  const user: StoredUser = {
    id: crypto.randomUUID(),
    username: DEV_USERNAME,
    passwordHash: hashPassword(password, salt),
    salt,
    role: 'developer',
    createdAt: Date.now(),
  };
  try {
    insertUser(user);
  } catch (err) {
    const again = getUserByUsername(DEV_USERNAME);
    if (again) return again;
    throw err;
  }
  return user;
}

/**
 * 内置管理员账号：
 * - 可用 ADMIN_USERNAME / ADMIN_PASSWORD 覆盖；
 * - 生产环境未配置 ADMIN_PASSWORD 时绝不创建或把密码重置为弱口令 admin；
 * - 非生产环境（本地开发/测试）未配置时默认 admin/admin 方便调试与单测。
 */
export function ensureAdmin(): StoredUser | null {
  const existing = getUserByUsername(ADMIN_USERNAME);
  const configuredPassword = process.env.ADMIN_PASSWORD?.trim();
  const isProd = process.env.NODE_ENV === 'production';
  if (existing) {
    if (existing.role !== 'developer') {
      updateUserRole(existing.id, 'developer');
      existing.role = 'developer';
    }
    // 仅在非生产环境且未显式配置 ADMIN_PASSWORD 时同步本地调试默认密码；生产环境绝不重置为弱口令
    if (!isProd && !configuredPassword) {
      const expected = hashPassword('admin', existing.salt);
      const a = Buffer.from(expected);
      const b = Buffer.from(existing.passwordHash);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        updateUserPassword(existing.id, expected);
        existing.passwordHash = expected;
      }
    }
    return existing;
  }
  if (isProd && !configuredPassword) {
    return null;
  }
  const password = configuredPassword || 'admin';
  const salt = crypto.randomBytes(16).toString('hex');
  const user: StoredUser = {
    id: crypto.randomUUID(),
    username: ADMIN_USERNAME,
    passwordHash: hashPassword(password, salt),
    salt,
    role: 'developer',
    createdAt: Date.now(),
  };
  try {
    insertUser(user);
  } catch (err) {
    const again = getUserByUsername(ADMIN_USERNAME);
    if (again) return again;
    throw err;
  }
  return user;
}

function toPublic(u: StoredUser): PublicUser {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    phone: u.phone,
    role: u.role,
    createdAt: u.createdAt,
  };
}

export function listUsers(): PublicUser[] {
  ensureDeveloper();
  ensureAdmin();
  return listStoredUsers().map(toPublic);
}

export function findById(id: string): StoredUser | null {
  return getUserById(id);
}

export function findByUsername(username: string): StoredUser | null {
  return getUserByUsername(username);
}

/** 账号密码校验：用户名、邮箱、手机号都可以当登录账号 */
export function verifyCredentials(account: string, password: string): StoredUser | null {
  ensureDeveloper();
  ensureAdmin();
  const user = findByUsername(account) ?? findByContact('email', account) ?? findByContact('sms', account);
  if (!user) return null;
  const input = hashPassword(password, user.salt);
  const a = Buffer.from(input);
  const b = Buffer.from(user.passwordHash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return user;
}

function validateUsername(username: string): string | null {
  if (username.length < 3 || username.length > 20) return '用户名长度需在 3~20 个字符之间';
  if (!/^[\w\u4e00-\u9fa5-]+$/.test(username)) return '用户名只能包含字母、数字、下划线、短横线或中文';
  return null;
}

/** 按邮箱/手机号查用户（验证码登录用）。查不到就是新用户。 */
export function findByContact(channel: 'email' | 'sms', target: string): StoredUser | null {
  return channel === 'email' ? getUserByEmail(target) : getUserByPhone(target);
}

/** 生成一个未被占用的用户名（验证码首次登录自动建号） */
function uniqueUsername(base: string): string {
  const clean = base.replace(/[^\w\u4e00-\u9fa5-]/g, '_').slice(0, 16);
  let name = clean.length >= 3 ? clean : `user_${clean || 'guest'}`.slice(0, 20);
  if (name.toLowerCase() === DEV_USERNAME.toLowerCase()) name = `${name}_1`;
  if (name.toLowerCase() === ADMIN_USERNAME.toLowerCase()) name = `${name}_1`;
  let candidate = name;
  let n = 1;
  while (findByUsername(candidate)) {
    candidate = `${name.slice(0, 17)}_${n++}`;
  }
  return candidate;
}

/**
 * 验证码确认过的新用户：写入账号、已验证的邮箱或手机号，以及用户自己设的密码。
 * 已存在的联系方式不会重复建号。
 */
export function registerVerifiedContact(
  channel: 'email' | 'sms',
  target: string,
  password: string,
  verifiedPhoneProvider?: string,
): { user?: StoredUser; error?: string } {
  ensureDeveloper();
  ensureAdmin();
  if (password.length < 6) return { error: '密码至少 6 位' };
  if (password.length > 72) return { error: '密码过长' };
  if (findByContact(channel, target)) {
    return { error: channel === 'email' ? '该邮箱已注册' : '该手机号已注册' };
  }

  const base = channel === 'email' ? target.split('@')[0] : `用户${target.slice(-4)}`;
  const username = uniqueUsername(base);
  const salt = crypto.randomBytes(16).toString('hex');
  const now = Date.now();
  const user: StoredUser = {
    id: crypto.randomUUID(),
    username,
    email: channel === 'email' ? target.trim().toLowerCase() : undefined,
    phone: channel === 'sms' ? target.replace(/[\s-]/g, '').replace(/^\+?86/, '') : undefined,
    passwordHash: hashPassword(password, salt),
    salt,
    role: 'user',
    createdAt: now,
  };
  try {
    insertUser(user, verifiedPhoneProvider);
  } catch (err) {
    if (isUniqueConstraint(err, 'user_emails')) return { error: '该邮箱已注册' };
    if (isUniqueConstraint(err, 'user_phones')) return { error: '该手机号已注册' };
    if (isUniqueConstraint(err, 'users')) return { error: '用户名已存在' };
    throw err;
  }
  return { user };
}

/** 注册：返回错误信息或用户 */
export function registerUser(
  username: string,
  password: string,
  contact?: { channel: 'email' | 'sms'; target: string }
): { user?: StoredUser; error?: string } {
  ensureDeveloper();
  ensureAdmin();
  const name = username.trim();
  const nameError = validateUsername(name);
  if (nameError) return { error: nameError };
  if (password.length < 6) return { error: '密码至少 6 位' };
  if (name.toLowerCase() === DEV_USERNAME.toLowerCase()) return { error: '该用户名已被保留' };
  if (name.toLowerCase() === ADMIN_USERNAME.toLowerCase()) return { error: '该用户名已被保留' };
  if (findByUsername(name)) return { error: '用户名已存在' };
  if (contact && findByContact(contact.channel, contact.target)) {
    return { error: contact.channel === 'email' ? '该邮箱已绑定其他账号' : '该手机号已绑定其他账号' };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const user: StoredUser = {
    id: crypto.randomUUID(),
    username: name,
    email: contact?.channel === 'email' ? contact.target : undefined,
    phone: contact?.channel === 'sms' ? contact.target : undefined,
    passwordHash: hashPassword(password, salt),
    salt,
    role: 'user',
    createdAt: Date.now(),
  };
  try {
    insertUser(user);
  } catch (err) {
    if (isUniqueConstraint(err, 'user_emails')) return { error: '该邮箱已绑定其他账号' };
    if (isUniqueConstraint(err, 'user_phones')) return { error: '该手机号已绑定其他账号' };
    if (isUniqueConstraint(err, 'users')) return { error: '用户名已存在' };
    throw err;
  }
  return { user };
}

/** 修改角色：developer 可设置任意非 developer 账号；admin 只能设置普通用户为管理员/取消 */
export function setUserRole(
  targetId: string,
  role: 'user' | 'admin',
  operator: { id: string; role: StoredRole }
): { user?: PublicUser; error?: string; status?: number } {
  const target = getUserById(targetId);
  if (!target) return { error: '用户不存在', status: 404 };
  if (target.role === 'developer') return { error: '开发者账号的角色不可修改', status: 403 };
  if (operator.role !== 'developer' && operator.role !== 'admin') {
    return { error: '没有管理权限', status: 403 };
  }
  if (operator.role === 'admin' && target.id === operator.id) {
    return { error: '不能修改自己的角色', status: 403 };
  }
  updateUserRole(target.id, role);
  return { user: toPublic({ ...target, role }) };
}

/** 微信 / QQ 首次登录建号，再次登录返回同一个账号。密码是随机的，不交给用户。 */
export function loginWithOAuth(provider: 'wechat' | 'qq', openid: string, displayName: string): StoredUser {
  const existing = getOAuthUser(provider, openid);
  if (existing) return existing;
  const fallback = provider === 'wechat' ? '微信用户' : 'QQ用户';
  const username = uniqueUsername(displayName.trim() || fallback);
  const salt = crypto.randomBytes(16).toString('hex');
  const user: StoredUser = {
    id: crypto.randomUUID(),
    username,
    passwordHash: hashPassword(crypto.randomBytes(24).toString('base64url'), salt),
    salt,
    role: 'user',
    createdAt: Date.now(),
  };
  insertUser(user);
  linkOAuth(provider, openid, user.id);
  return user;
}

export function toIdentity(u: StoredUser) {
  return { sub: u.id, username: u.username, role: u.role };
}
