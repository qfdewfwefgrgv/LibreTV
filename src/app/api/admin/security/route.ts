import { NextResponse } from 'next/server';
import { sessionIdentityFromRequest } from '@/lib/auth';
import {
  addWhitelistIp,
  banIp,
  clearAutoBans,
  getDosSnapshot,
  isValidIpInput,
  removeWhitelistIp,
  setUnderAttackMode,
  unbanIp,
} from '@/lib/dos-guard';
import { isCrossSiteWrite } from '@/lib/session-attach';
import { findById } from '@/lib/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function requireAdmin(req: Request): NextResponse | null {
  const identity = sessionIdentityFromRequest(req);
  if (!identity) {
    return NextResponse.json({ success: false, error: '请先登录' }, { status: 401 });
  }
  const stored = identity.role === 'guest' ? null : findById(identity.sub);
  const role = stored?.role;
  if (role !== 'admin' && role !== 'developer') {
    return NextResponse.json({ success: false, error: '没有管理权限' }, { status: 403 });
  }
  return null;
}

/** 获取实时防 DoS / CC 防护态势（仅管理员/开发者） */
export async function GET(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  return NextResponse.json({ success: true, ...getDosSnapshot() });
}

type SecurityActionBody =
  | { action: 'toggle_under_attack'; enabled: boolean }
  | { action: 'ban_ip'; ip: string }
  | { action: 'unban_ip'; ip: string }
  | { action: 'whitelist_add'; ip: string }
  | { action: 'whitelist_remove'; ip: string }
  | { action: 'clear_auto_bans' };

/** 管理员操作防 DoS 策略：切换高危防御模式、管理 IP 黑白名单、清空自动封禁 */
export async function POST(req: Request) {
  if (isCrossSiteWrite(req)) {
    return NextResponse.json({ success: false, error: '拒绝跨站请求' }, { status: 403 });
  }
  const denied = requireAdmin(req);
  if (denied) return denied;

  let body: SecurityActionBody;
  try {
    body = (await req.json()) as SecurityActionBody;
  } catch {
    return NextResponse.json({ success: false, error: '请求格式错误' }, { status: 400 });
  }

  switch (body.action) {
    case 'toggle_under_attack':
      setUnderAttackMode(Boolean(body.enabled));
      break;
    case 'ban_ip':
      if (!isValidIpInput(body.ip || '') || !banIp(body.ip)) {
        return NextResponse.json({ success: false, error: 'IP 格式无效或不允许封禁本机地址' }, { status: 400 });
      }
      break;
    case 'unban_ip':
      unbanIp(body.ip || '');
      break;
    case 'whitelist_add':
      if (!isValidIpInput(body.ip || '') || !addWhitelistIp(body.ip)) {
        return NextResponse.json({ success: false, error: 'IP 格式无效' }, { status: 400 });
      }
      break;
    case 'whitelist_remove':
      removeWhitelistIp(body.ip || '');
      break;
    case 'clear_auto_bans':
      clearAutoBans();
      break;
    default:
      return NextResponse.json({ success: false, error: '未知操作' }, { status: 400 });
  }

  return NextResponse.json({ success: true, ...getDosSnapshot() });
}
