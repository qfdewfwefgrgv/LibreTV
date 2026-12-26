import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { sessionIdentityFromRequest } from './auth';
import { clientIp } from './session-attach';

/**
 * 应用层防 DoS / CC 攻击引擎（运行在 Node.js 服务端）：
 * - 5 档分级限流（auth / search / probe / media / general），兼顾正常看片/地图瓦片高并发；
 * - 连续触发限流自动阶梯封禁 IP（15 分钟 → 1 小时 → 6 小时），防自动化脚本持续消耗上游与带宽；
 * - 支持管理员一键开启「高危防御模式（Under Attack Mode）」：收紧限流并要求重接口携带登录态；
 * - 支持永久黑白名单持久化到 `${DATA_DIR}/dos-policy.json`（重建容器不丢失）；
 * - 内存结构有严格上限（MAX_TRACKED_IPS），避免随机伪造 IP 洪水导致 Node 进程 OOM。
 */

export type DosTier = 'auth' | 'search' | 'probe' | 'media' | 'general';

interface TierRule {
  /** 时间窗口（毫秒） */
  windowMs: number;
  /** 常规模式下窗口内允许最大请求数 */
  max: number;
  /** 高危防御模式下窗口内允许最大请求数 */
  underAttackMax: number;
  /** 高危防御模式下是否要求必须已登录（防未认证肉鸡打穿重接口） */
  requireAuthUnderAttack?: boolean;
}

export const DOS_TIER_RULES: Record<DosTier, TierRule> = {
  auth: { windowMs: 60_000, max: 18, underAttackMax: 8 },
  search: { windowMs: 60_000, max: 36, underAttackMax: 14, requireAuthUnderAttack: true },
  probe: { windowMs: 60_000, max: 45, underAttackMax: 15, requireAuthUnderAttack: true },
  media: { windowMs: 60_000, max: 300, underAttackMax: 120, requireAuthUnderAttack: true },
  general: { windowMs: 60_000, max: 120, underAttackMax: 50 },
};

/** 触发自动封禁的违规阈值：2 分钟内撞限 5 次自动封禁 */
const STRIKE_WINDOW_MS = 2 * 60_000;
const AUTO_BAN_STRIKE_THRESHOLD = 5;
const BAN_LADDER_MS = [15 * 60_000, 60 * 60_000, 6 * 60 * 60_000];
const MAX_TRACKED_IPS = 8000;
const MAX_RECENT_EVENTS = 60;

export interface DosEvent {
  at: number;
  ip: string;
  tier: DosTier;
  path: string;
  action: 'rate_limited' | 'auto_banned' | 'blacklisted' | 'under_attack_auth';
  detail: string;
}

export interface AutoBanRecord {
  ip: string;
  until: number;
  level: number;
  reason: string;
  bannedAt: number;
}

export interface DosPolicy {
  underAttackMode: boolean;
  blacklist: string[];
  whitelist: string[];
  updatedAt: number;
}

interface IpWindowCounter {
  count: number;
  resetAt: number;
}

interface IpStrikeState {
  strikes: number;
  windowStart: number;
  banLevel: number;
}

interface DosRuntimeState {
  startedAt: number;
  totalChecked: number;
  totalBlocked: number;
  /** key: `${tier}:${ip}` */
  buckets: Map<string, IpWindowCounter>;
  /** key: ip → 最近 60s 活跃请求计数（用于后台实时 Top IP 监控） */
  activity: Map<string, IpWindowCounter>;
  strikes: Map<string, IpStrikeState>;
  autoBans: Map<string, AutoBanRecord>;
  events: DosEvent[];
  policy: DosPolicy;
  policyLoaded: boolean;
}

const GLOBAL_KEY = '__libretv_dos_guard_v1__';

function createInitialState(): DosRuntimeState {
  return {
    startedAt: Date.now(),
    totalChecked: 0,
    totalBlocked: 0,
    buckets: new Map(),
    activity: new Map(),
    strikes: new Map(),
    autoBans: new Map(),
    events: [],
    policy: {
      underAttackMode: false,
      blacklist: [],
      whitelist: [],
      updatedAt: Date.now(),
    },
    policyLoaded: false,
  };
}

function getState(): DosRuntimeState {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = createInitialState();
  }
  const st = g[GLOBAL_KEY] as DosRuntimeState;
  if (!st.policyLoaded) {
    st.policyLoaded = true;
    loadPolicyFromDisk(st);
  }
  return st;
}

function policyFilePath(): string | null {
  if (process.env.VITEST || process.env.NODE_ENV === 'test') return null;
  const dir = process.env.DATA_DIR || path.join(process.cwd(), 'data');
  return path.join(dir, 'dos-policy.json');
}

function loadPolicyFromDisk(st: DosRuntimeState): void {
  const file = policyFilePath();
  if (!file) return;
  try {
    if (!fs.existsSync(file)) return;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<DosPolicy>;
    st.policy = {
      underAttackMode: raw.underAttackMode === true,
      blacklist: Array.isArray(raw.blacklist) ? raw.blacklist.filter((x): x is string => typeof x === 'string' && isValidIpInput(x)) : [],
      whitelist: Array.isArray(raw.whitelist) ? raw.whitelist.filter((x): x is string => typeof x === 'string' && isValidIpInput(x)) : [],
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    };
  } catch {
    /* 策略文件损坏时回落内存默认值，绝不阻塞服务启动 */
  }
}

function savePolicyToDisk(policy: DosPolicy): void {
  const file = policyFilePath();
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(policy, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch {
    /* 只读卷或测试环境下忽略写盘失败 */
  }
}

export function normalizeIp(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('::ffff:')) return trimmed.slice(7);
  return trimmed;
}

export function isValidIpInput(raw: string): boolean {
  const ip = normalizeIp(raw);
  if (!ip || ip.length > 64) return false;
  // IPv4 或 IPv6 基础格式校验，防止写入畸形字符串
  return /^[0-9a-fA-F:.]+$/.test(ip) && (ip.includes('.') || ip.includes(':'));
}

export function isLoopbackIp(ip: string): boolean {
  const n = normalizeIp(ip);
  return !n || n === 'unknown' || n === '127.0.0.1' || n === '::1';
}

function pruneMapIfFull<V>(map: Map<string, V>, now: number, isExpired: (v: V, now: number) => boolean): void {
  if (map.size < MAX_TRACKED_IPS) return;
  for (const [k, v] of map) {
    if (isExpired(v, now)) map.delete(k);
  }
  // 若清理过期后仍满（伪造海量新 IP 洪泛），淘汰最老的 25% 保内存安全
  if (map.size >= MAX_TRACKED_IPS) {
    let drop = Math.floor(MAX_TRACKED_IPS * 0.25);
    for (const k of map.keys()) {
      map.delete(k);
      if (--drop <= 0) break;
    }
  }
}

function pushEvent(st: DosRuntimeState, ev: DosEvent): void {
  st.events.unshift(ev);
  if (st.events.length > MAX_RECENT_EVENTS) st.events.length = MAX_RECENT_EVENTS;
}

export interface DosCheckResult {
  allowed: boolean;
  status?: 403 | 429;
  retryAfterSec?: number;
  limit?: number;
  remaining?: number;
  reason?: string;
}

/**
 * 纯判定入口：对指定 IP + 分级检查是否放行。
 * 便于单测直接注入时间戳与 IP，无需构造真实 Socket。
 */
export function evaluateDosRequest(params: {
  ip: string;
  tier: DosTier;
  pathname: string;
  authenticated?: boolean;
  now?: number;
}): DosCheckResult {
  const st = getState();
  const now = params.now ?? Date.now();
  const ip = normalizeIp(params.ip);
  st.totalChecked += 1;

  // 本地回环与白名单永远放行（不误伤宿主机自检、管理员本人）
  if (isLoopbackIp(ip) || st.policy.whitelist.includes(ip)) {
    return { allowed: true };
  }

  // 1) 记录最近 60s 活跃度
  pruneMapIfFull(st.activity, now, (v, t) => v.resetAt <= t);
  const act = st.activity.get(ip);
  if (!act || act.resetAt <= now) {
    st.activity.set(ip, { count: 1, resetAt: now + 60_000 });
  } else {
    act.count += 1;
  }

  // 2) 手动永久黑名单
  if (st.policy.blacklist.includes(ip)) {
    st.totalBlocked += 1;
    pushEvent(st, {
      at: now,
      ip,
      tier: params.tier,
      path: params.pathname,
      action: 'blacklisted',
      detail: '命中管理员黑名单',
    });
    return { allowed: false, status: 403, reason: '当前 IP 已被管理员封禁' };
  }

  // 3) 自动封禁期内直接拒绝
  const ban = st.autoBans.get(ip);
  if (ban) {
    if (ban.until > now) {
      st.totalBlocked += 1;
      const retryAfterSec = Math.max(1, Math.ceil((ban.until - now) / 1000));
      return {
        allowed: false,
        status: 429,
        retryAfterSec,
        reason: `请求过于频繁，IP 已临时封禁（${retryAfterSec} 秒后自动解除）`,
      };
    }
    st.autoBans.delete(ip);
  }

  const rule = DOS_TIER_RULES[params.tier];

  // 4) 高危防御模式：未登录请求直接挡在重接口之外
  if (st.policy.underAttackMode && rule.requireAuthUnderAttack && !params.authenticated) {
    st.totalBlocked += 1;
    pushEvent(st, {
      at: now,
      ip,
      tier: params.tier,
      path: params.pathname,
      action: 'under_attack_auth',
      detail: '高危防御模式已开启，拒绝未登录访问重接口',
    });
    return {
      allowed: false,
      status: 429,
      retryAfterSec: 10,
      reason: '站点当前处于高危防攻击模式，请先登录后再访问',
    };
  }

  // 5) 分级限流窗口检查
  const limit = st.policy.underAttackMode ? rule.underAttackMax : rule.max;
  const bucketKey = `${params.tier}:${ip}`;
  pruneMapIfFull(st.buckets, now, (v, t) => v.resetAt <= t);
  let bucket = st.buckets.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 1, resetAt: now + rule.windowMs };
    st.buckets.set(bucketKey, bucket);
    return { allowed: true, limit, remaining: Math.max(0, limit - 1) };
  }

  if (bucket.count < limit) {
    bucket.count += 1;
    return { allowed: true, limit, remaining: Math.max(0, limit - bucket.count) };
  }

  // 超过限流阈值 → 累计违规次数，达标触发自动阶梯封禁
  st.totalBlocked += 1;
  pruneMapIfFull(st.strikes, now, (v, t) => t - v.windowStart > STRIKE_WINDOW_MS * 3);
  let strike = st.strikes.get(ip);
  if (!strike || now - strike.windowStart > STRIKE_WINDOW_MS) {
    strike = { strikes: 1, windowStart: now, banLevel: strike?.banLevel ?? 0 };
    st.strikes.set(ip, strike);
  } else {
    strike.strikes += 1;
  }

  if (strike.strikes >= AUTO_BAN_STRIKE_THRESHOLD) {
    const nextLevel = Math.min(strike.banLevel + 1, BAN_LADDER_MS.length);
    const banDuration = BAN_LADDER_MS[nextLevel - 1];
    strike.banLevel = nextLevel;
    strike.strikes = 0;
    strike.windowStart = now;
    const record: AutoBanRecord = {
      ip,
      until: now + banDuration,
      level: nextLevel,
      reason: `高频撞限（${params.tier}）自动触发 ${Math.round(banDuration / 60_000)} 分钟封禁`,
      bannedAt: now,
    };
    st.autoBans.set(ip, record);
    pushEvent(st, {
      at: now,
      ip,
      tier: params.tier,
      path: params.pathname,
      action: 'auto_banned',
      detail: record.reason,
    });
    const retryAfterSec = Math.ceil(banDuration / 1000);
    return {
      allowed: false,
      status: 429,
      retryAfterSec,
      limit,
      remaining: 0,
      reason: `请求异常频繁，当前 IP 已被临时封禁 ${Math.round(banDuration / 60_000)} 分钟`,
    };
  }

  pushEvent(st, {
    at: now,
    ip,
    tier: params.tier,
    path: params.pathname,
    action: 'rate_limited',
    detail: `超过 ${params.tier} 限流（${limit} 次/分，违规 ${strike.strikes}/${AUTO_BAN_STRIKE_THRESHOLD}）`,
  });
  const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  return {
    allowed: false,
    status: 429,
    retryAfterSec,
    limit,
    remaining: 0,
    reason: '请求过于频繁，请稍后再试',
  };
}

/** 路由级一键接入：不通过时直接返回带标准限流头的 429/403 响应，通过返回 null */
export function enforceDosGuard(req: Request, tier: DosTier): NextResponse | null {
  const ip = clientIp(req);
  let pathname = '/';
  try {
    pathname = new URL(req.url).pathname;
  } catch {
    /* 忽略异常 URL */
  }
  const authenticated = Boolean(sessionIdentityFromRequest(req));
  const verdict = evaluateDosRequest({ ip, tier, pathname, authenticated });
  if (verdict.allowed) return null;

  const headers: Record<string, string> = {
    'Cache-Control': 'no-store',
  };
  if (verdict.retryAfterSec) headers['Retry-After'] = String(verdict.retryAfterSec);
  if (verdict.limit !== undefined) {
    headers['X-RateLimit-Limit'] = String(verdict.limit);
    headers['X-RateLimit-Remaining'] = String(verdict.remaining ?? 0);
  }
  return NextResponse.json(
    { error: verdict.reason || '请求过于频繁，请稍后再试', blocked: true },
    { status: verdict.status ?? 429, headers }
  );
}

// —— 管理员控制台读写接口 ——

export function getDosSnapshot(now = Date.now()) {
  const st = getState();
  // 清理过期自动封禁
  for (const [ip, rec] of st.autoBans) {
    if (rec.until <= now) st.autoBans.delete(ip);
  }
  const activeAutoBans = [...st.autoBans.values()].sort((a, b) => b.bannedAt - a.bannedAt);
  const topIps = [...st.activity.entries()]
    .filter(([, c]) => c.resetAt > now)
    .map(([ip, c]) => ({
      ip,
      requestsLastMin: c.count,
      banned: st.policy.blacklist.includes(ip) || st.autoBans.has(ip),
      whitelisted: st.policy.whitelist.includes(ip),
    }))
    .sort((a, b) => b.requestsLastMin - a.requestsLastMin)
    .slice(0, 15);

  return {
    startedAt: st.startedAt,
    totalChecked: st.totalChecked,
    totalBlocked: st.totalBlocked,
    underAttackMode: st.policy.underAttackMode,
    blacklist: [...st.policy.blacklist],
    whitelist: [...st.policy.whitelist],
    activeAutoBans,
    topIps,
    recentEvents: st.events.slice(0, 40),
    tiers: DOS_TIER_RULES,
  };
}

export function setUnderAttackMode(enabled: boolean): void {
  const st = getState();
  st.policy.underAttackMode = enabled;
  st.policy.updatedAt = Date.now();
  savePolicyToDisk(st.policy);
}

export function banIp(rawIp: string): boolean {
  if (!isValidIpInput(rawIp)) return false;
  const ip = normalizeIp(rawIp);
  if (isLoopbackIp(ip)) return false;
  const st = getState();
  st.policy.whitelist = st.policy.whitelist.filter((x) => x !== ip);
  if (!st.policy.blacklist.includes(ip)) {
    st.policy.blacklist = [ip, ...st.policy.blacklist].slice(0, 500);
  }
  st.policy.updatedAt = Date.now();
  savePolicyToDisk(st.policy);
  return true;
}

export function unbanIp(rawIp: string): void {
  const ip = normalizeIp(rawIp);
  const st = getState();
  st.policy.blacklist = st.policy.blacklist.filter((x) => x !== ip);
  st.autoBans.delete(ip);
  st.strikes.delete(ip);
  st.policy.updatedAt = Date.now();
  savePolicyToDisk(st.policy);
}

export function addWhitelistIp(rawIp: string): boolean {
  if (!isValidIpInput(rawIp)) return false;
  const ip = normalizeIp(rawIp);
  const st = getState();
  st.policy.blacklist = st.policy.blacklist.filter((x) => x !== ip);
  st.autoBans.delete(ip);
  st.strikes.delete(ip);
  if (!st.policy.whitelist.includes(ip)) {
    st.policy.whitelist = [ip, ...st.policy.whitelist].slice(0, 200);
  }
  st.policy.updatedAt = Date.now();
  savePolicyToDisk(st.policy);
  return true;
}

export function removeWhitelistIp(rawIp: string): void {
  const ip = normalizeIp(rawIp);
  const st = getState();
  st.policy.whitelist = st.policy.whitelist.filter((x) => x !== ip);
  st.policy.updatedAt = Date.now();
  savePolicyToDisk(st.policy);
}

export function clearAutoBans(): number {
  const st = getState();
  const count = st.autoBans.size;
  st.autoBans.clear();
  st.strikes.clear();
  return count;
}

/** 仅用于单元测试重置内存态 */
export function _resetDosGuardForTest(): void {
  const g = globalThis as Record<string, unknown>;
  const fresh = createInitialState();
  fresh.policyLoaded = true;
  g[GLOBAL_KEY] = fresh;
}
