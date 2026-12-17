/**
 * 验证码「发送」接口的防护。
 *
 * 图形验证码已挪到最终提交阶段（登录 / 重置密码），因此发送端必须自己限流：
 * 短信按条扣套餐包，放开后会被脚本刷量、骚扰任意号码并触发阿里云风控。
 * 内存实现，单容器部署足够；与 otp.ts 的「同一目标 60 秒冷却」叠加生效。
 */

const IP_WINDOW_MS = 10 * 60 * 1000;
/** 单 IP 10 分钟内最多发送次数 */
const IP_MAX = 10;
/** 单 IP 10 分钟内最多骚扰多少个不同联系方式 */
const IP_TARGETS_MAX = 5;
/** 全局每日发送上限，防止付费套餐包被刷爆（内存计数，容器重启后重置） */
const DAILY_MAX = 200;

interface IpEntry {
  count: number;
  resetAt: number;
  targets: Set<string>;
}

const ipMap = new Map<string, IpEntry>();
let daily = { day: '', count: 0 };

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** 从代理头取客户端 IP；取不到时归入 unknown 共用配额 */
export function requestIp(req: Request): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'
  );
}

/** 检查并计入一次发送；返回 false 时不应调用真实发送通道 */
export function checkSendLimit(ip: string, target: string): { ok: boolean; error?: string } {
  const now = Date.now();
  const day = today();
  if (daily.day !== day) daily = { day, count: 0 };
  if (daily.count >= DAILY_MAX) {
    return { ok: false, error: '今日验证码发送量已达上限，请明天再试' };
  }

  let entry = ipMap.get(ip);
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + IP_WINDOW_MS, targets: new Set() };
    ipMap.set(ip, entry);
  }
  if (entry.count >= IP_MAX) {
    return { ok: false, error: '操作过于频繁，请 10 分钟后再试' };
  }
  if (!entry.targets.has(target) && entry.targets.size >= IP_TARGETS_MAX) {
    return { ok: false, error: '操作过于频繁，请 10 分钟后再试' };
  }

  entry.count += 1;
  entry.targets.add(target);
  daily.count += 1;
  return { ok: true };
}

/** 定期清理过期 IP 记录，避免 Map 无界增长 */
if (typeof setInterval === 'function') {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of ipMap) {
      if (now > entry.resetAt) ipMap.delete(ip);
    }
  }, 60 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
}
