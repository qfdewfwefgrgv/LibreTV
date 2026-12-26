import { NextResponse } from 'next/server';
import { checkBucketRateLimit } from '@/lib/auth';
import { enforceDosGuard } from '@/lib/dos-guard';
import { clientIp, isCrossSiteWrite } from '@/lib/session-attach';
import {
  cancelOtp,
  channelConfigured,
  isEmailConfigured,
  issueOtp,
  normalizeTarget,
  sendCodeToEmail,
  sendOtp,
  updateOtpCode,
  type OtpChannel,
} from '@/lib/otp';
import { isOtpProviderError } from '@/lib/otp-error';
import { findByContact } from '@/lib/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 发送邮箱/手机验证码。
 * 只校验手机号或邮箱。图形验证码是一次性的，留到点击登录/注册时再校验，
 * 避免用户还没登录就把图片验证码消耗掉。
 * 同一目标 60 秒冷却，发送失败会撤销本次占位，不占用冷却。
 *
 * 短信通道的第三方错误码会映射成中文提示 + 正确的状态码（429 限流 / 503 通道不可用），
 * 并把原始 code 放在 providerCode 里，方便站长对照阿里云文档排查。
 */

interface ProviderHint {
  status: number;
  text: string;
}

const PROVIDER_HINTS: Record<string, ProviderHint> = {
  'biz.FREQUENCY': {
    status: 429,
    text: '短信发送太频繁了（阿里云频控）。请 1 分钟后再点一次，或改用邮箱验证码。',
  },
  FREQUENCY_FAIL: {
    status: 429,
    text: '短信发送太频繁了（阿里云频控）。请 1 分钟后再点一次，或改用邮箱验证码。',
  },
  'isv.BUSINESS_LIMIT_CONTROL': {
    status: 429,
    text: '这个号码今天收到的验证码已达上限，请明天再试，或改用邮箱验证码。',
  },
  'isp.QPS_LIMIT': {
    status: 429,
    text: '短信接口请求太密集，请稍后再试，或改用邮箱验证码。',
  },
  UNKNOWN: {
    status: 503,
    text: '短信通道暂时不可用（阿里云返回 UNKNOWN），请稍后重试，或改用邮箱验证码。',
  },
  'isp.UNKNOWN': {
    status: 503,
    text: '短信通道暂时不可用（阿里云返回 UNKNOWN），请稍后重试，或改用邮箱验证码。',
  },
  'isp.SYSTEM_ERROR': {
    status: 503,
    text: '阿里云短信接口临时故障，请稍后重试，或改用邮箱验证码。',
  },
  FUNCTION_NOT_OPENED: {
    status: 503,
    text: '阿里云账号还没开通「短信认证」功能，请在号码认证控制台开通后再试。',
  },
  'isv.PRODUCT_UNSUBSCRIBE': {
    status: 503,
    text: '阿里云号码认证服务未开通，请在号码认证控制台开通后再试。',
  },
  'isv.PRODUCT_UN_SUBSCRIPT': {
    status: 503,
    text: '该阿里云账号未开通云通信产品，请在号码认证控制台开通后再试。',
  },
  'isv.OUT_OF_SERVICE': {
    status: 503,
    text: '阿里云账号欠费/停机，短信已停止发送，请充值后重试。',
  },
  'isv.RAM_PERMISSION_DENY': {
    status: 503,
    text: '阿里云子账号缺少号码认证权限（需 AliyunDypnsFullAccess），请到 RAM 授权。',
  },
  'isv.INVALID_PARAMETERS': {
    status: 503,
    text: '短信签名或模板无效，请检查 ALIYUN_DYPNS_SIGN_NAME / ALIYUN_DYPNS_TEMPLATE_CODE 是否与控制台一致。',
  },
  'isv.MOBILE_NUMBER_ILLEGAL': {
    status: 400,
    text: '该手机号不被运营商接受，请检查号码是否填写正确。',
  },
};

function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  if (!domain) return email;
  const head = name.slice(0, 1) || '*';
  return `${head}${'*'.repeat(Math.max(1, Math.min(4, name.length - 1)))}@${domain}`;
}

export async function POST(req: Request) {
  if (isCrossSiteWrite(req)) {
    return NextResponse.json({ success: false, error: '拒绝跨站请求' }, { status: 403 });
  }
  const dosDenied = enforceDosGuard(req, 'auth');
  if (dosDenied) return dosDenied;
  if (!checkBucketRateLimit(`otp:${clientIp(req)}`, 10, 10 * 60 * 1000)) {
    return NextResponse.json(
      { success: false, error: '发送验证码过于频繁，请 10 分钟后再试' },
      { status: 429 }
    );
  }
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
    const providerCode = isOtpProviderError(err) ? err.code : undefined;
    console.error(`[OTP] 发送失败 channel=${channel} target=${target} code=${providerCode ?? '-'}`, err);

    // —— 短信挂掉时，如果这个手机号绑定过邮箱，直接把同一枚验证码改发邮箱 ——
    if (channel === 'sms' && isEmailConfigured()) {
      const bound = findByContact('sms', target);
      if (bound?.email) {
        try {
          await sendCodeToEmail(bound.email, issued.code);
          return NextResponse.json({
            success: true,
            cooldown: 60,
            viaEmail: maskEmail(bound.email),
            note: '短信通道异常，验证码已改发到你绑定的邮箱',
          });
        } catch (mailErr) {
          console.error('[OTP] 备用邮箱也发送失败', mailErr);
        }
      }
    }

    cancelOtp(channel, target);
    const hint = providerCode ? PROVIDER_HINTS[providerCode] : undefined;
    const rawMessage = err instanceof Error ? err.message : '验证码发送失败';
    const message =
      providerCode === 'LOCAL_QUOTA'
        ? rawMessage
        : hint
          ? `${hint.text}（${rawMessage}）`
          : rawMessage;
    const status = providerCode === 'LOCAL_QUOTA' ? 429 : 502;
    return NextResponse.json(
      { success: false, error: message, providerCode, canFallbackEmail: channel === 'sms' },
      { status }
    );
  }

  return NextResponse.json({ success: true, cooldown: 60 });
}