import { NextResponse } from 'next/server';
import {
  cancelOtp,
  channelConfigured,
  issueOtp,
  normalizeTarget,
  sendOtp,
  updateOtpCode,
  type OtpChannel,
} from '@/lib/otp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 发送邮箱/手机验证码。
 * 只校验手机号或邮箱。图形验证码是一次性的，留到点击登录/注册时再校验，
 * 避免用户还没登录就把图片验证码消耗掉。
 * 同一目标 60 秒冷却，发送失败会撤销本次占位，不占用冷却。
 */
export async function POST(req: Request) {
  let body: {
    channel?: OtpChannel;
    target?: string;
  } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ success: false, error: '请求格式错误' }, { status: 400 });
  }

  const channel: OtpChannel = body.channel === 'sms' ? 'sms' : 'email';

  const normalized = normalizeTarget(channel, body.target ?? '');
  if (normalized.error || !normalized.target) {
    return NextResponse.json({ success: false, error: normalized.error }, { status: 400 });
  }
  const target = normalized.target;

  if (!channelConfigured(channel)) {
    // 未配置邮件/短信通道：不阻断流程，而是把验证码打印到服务端日志，
    // 前端据此提示用户去终端查看。配置好 SMTP_* / ALIYUN_DYPNS_* / ALIYUN_SMS_* 后自动切回真实发送。
    const issued = issueOtp(channel, target);
    if (issued.error || !issued.code) {
      return NextResponse.json({ success: false, error: issued.error ?? '生成验证码失败' }, { status: 429 });
    }
    console.log(`[OTP] ${channel === 'email' ? '邮箱' : '手机'} ${target} 验证码：${issued.code}（5 分钟内有效）`);
    return NextResponse.json({ success: true, cooldown: 60, devMode: true });
  }

  const issued = issueOtp(channel, target);
  if (issued.error || !issued.code) {
    return NextResponse.json({ success: false, error: issued.error ?? '生成验证码失败' }, { status: 429 });
  }

  try {
    const sentCode = await sendOtp(channel, target, issued.code);
    // 阿里云号码认证「短信认证」由平台生成验证码并返回，需覆盖本地占位码
    if (sentCode) updateOtpCode(channel, target, sentCode);
  } catch (err) {
    cancelOtp(channel, target);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : '验证码发送失败' },
      { status: 502 }
    );
  }

  return NextResponse.json({ success: true, cooldown: 60 });
}
