import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/auth';
import { verifyCaptcha } from '@/lib/captcha';
import {
  cancelOtp,
  channelConfigured,
  issueOtp,
  normalizeTarget,
  sendOtp,
  updateOtpCode,
  verifyOtp,
  type OtpChannel,
} from '@/lib/otp';
import { checkSendLimit, requestIp } from '@/lib/send-limit';
import { findByContact, resetPasswordByContact } from '@/lib/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 找回密码（两步）：
 *  - stage=send：图形验证码 → 校验邮箱/手机号已绑定账号 → 发送 1 分钟验证码；
 *  - stage=reset：图形验证码 + 邮箱/手机 + 验证码 + 新密码 → 校验验证码后重置密码。
 *
 * 安全要点：
 *  - 发送前确认联系方式确实绑定账号，未绑定不发送（避免给任意邮箱发骚扰邮件）；
 *  - 统一错误文案，不区分「账号不存在」，避免账号枚举；
 *  - 验证码复用 otp.ts 的 1 分钟 TTL、5 次上限、60 秒冷却，成功即作废；
 *  - 最终提交要求一次性图形验证码；发送阶段叠加 IP 限流、多目标限制与全局日发送上限，
 *    防止付费短信接口被脚本刷量。
 */

type ResetBody = {
  stage?: 'send' | 'reset';
  channel?: OtpChannel;
  target?: string;
  code?: string;
  newPassword?: string;
  captchaId?: string;
  captchaCode?: string;
};

export async function POST(req: Request) {
  const ip = requestIp(req);
  if (!checkRateLimit(ip)) {
    return NextResponse.json({ success: false, error: '尝试次数过多，请 10 分钟后再试' }, { status: 429 });
  }

  let body: ResetBody = {};
  try {
    body = (await req.json()) as ResetBody;
  } catch {
    return NextResponse.json({ success: false, error: '请求格式错误' }, { status: 400 });
  }

  const stage = body.stage === 'reset' ? 'reset' : 'send';
  const channel: OtpChannel = body.channel === 'sms' ? 'sms' : 'email';

  // 图形验证码只在最终提交（stage=reset）时校验；发送阶段靠限流防护付费短信接口
  if (stage === 'reset' && !verifyCaptcha(body.captchaId, body.captchaCode)) {
    return NextResponse.json(
      { success: false, error: '图形验证码错误或已过期，请刷新验证码后重试', captcha: true },
      { status: 400 }
    );
  }

  const normalized = normalizeTarget(channel, body.target ?? '');
  if (normalized.error || !normalized.target) {
    return NextResponse.json({ success: false, error: normalized.error }, { status: 400 });
  }
  const target = normalized.target;

  // 统一口径：无论账号是否存在都返回相同提示，避免账号枚举
  const bound = Boolean(findByContact(channel, target));
  const genericError = '若该邮箱/手机号已绑定账号，验证码将发送至该地址';

  if (stage === 'send') {
    if (!bound) {
      return NextResponse.json({ success: true, message: genericError, cooldown: 60 });
    }
    const limit = checkSendLimit(ip, `${channel}:${target}`);
    if (!limit.ok) {
      return NextResponse.json({ success: false, error: limit.error }, { status: 429 });
    }
    if (!channelConfigured(channel)) {
      // 未配置通道：打印到服务端日志，前端提示开发模式
      const issued = issueOtp(channel, target);
      if (issued.error || !issued.code) {
        return NextResponse.json({ success: false, error: issued.error ?? '生成验证码失败' }, { status: 429 });
      }
      console.log(`[OTP-RESET] ${channel === 'email' ? '邮箱' : '手机'} ${target} 验证码：${issued.code}（1 分钟内有效）`);
      return NextResponse.json({ success: true, message: genericError, cooldown: 60, devMode: true });
    }
    const issued = issueOtp(channel, target);
    if (issued.error || !issued.code) {
      return NextResponse.json({ success: false, error: issued.error ?? '生成验证码失败' }, { status: 429 });
    }
    try {
      const sentCode = await sendOtp(channel, target, issued.code);
      if (sentCode) updateOtpCode(channel, target, sentCode);
    } catch (err) {
      cancelOtp(channel, target);
      return NextResponse.json(
        { success: false, error: err instanceof Error ? err.message : '验证码发送失败' },
        { status: 502 }
      );
    }
    return NextResponse.json({ success: true, message: genericError, cooldown: 60 });
  }

  // stage = reset
  const verdict = verifyOtp(channel, target, String(body.code ?? ''));
  if (!verdict.ok) {
    return NextResponse.json({ success: false, error: verdict.error }, { status: 401 });
  }
  const result = resetPasswordByContact(channel, target, String(body.newPassword ?? ''));
  if (result.error) {
    return NextResponse.json({ success: false, error: result.error }, { status: 400 });
  }
  return NextResponse.json({ success: true });
}
