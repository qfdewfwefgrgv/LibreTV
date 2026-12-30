import crypto from 'node:crypto';
import { parseEndpoint, percentEncode } from './aliyun-sms';
import { OtpProviderError } from './otp-error';

/**
 * 阿里云号码认证服务「短信认证」dypnsapi / 2017-05-25 / SendSmsVerifyCode。
 * 个人实名可用，使用控制台赠送的签名与模板（例如 恒创联众 / 100001）。
 * 采用 RPC 风格 HMAC-SHA1 签名，不依赖任何 SDK。
 *
 * 注意：这里由阿里云生成验证码并原样返回（ReturnVerifyCode=true），
 * 调用方必须用返回的 VerifyCode 覆盖本地占位码，否则用户收到的码无法通过校验。
 */

const DEFAULT_ENDPOINT = 'dypnsapi.aliyuncs.com';
const VERSION = '2017-05-25';
const ACTION = 'SendSmsVerifyCode';

export interface AliyunDypnsConfig {
  accessKeyId: string;
  accessKeySecret: string;
  signName: string;
  templateCode: string;
  region: string;
  endpoint: string;
  /** 模板里 ${min} 的值（分钟），必须与本地 OTP 有效期一致，默认 5 */
  minutes: string;
}

function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

/** 读取环境变量；四项必填缺任意一项就视为未配置。 */
export function readAliyunDypnsConfig(): AliyunDypnsConfig | null {
  const accessKeyId = env('ALIYUN_DYPNS_ACCESS_KEY_ID');
  const accessKeySecret = env('ALIYUN_DYPNS_ACCESS_KEY_SECRET');
  const signName = env('ALIYUN_DYPNS_SIGN_NAME');
  const templateCode = env('ALIYUN_DYPNS_TEMPLATE_CODE');
  if (!accessKeyId || !accessKeySecret || !signName || !templateCode) return null;
  const minutes = env('ALIYUN_DYPNS_TEMPLATE_MINUTES') || '5';
  return {
    accessKeyId,
    accessKeySecret,
    signName,
    templateCode,
    region: env('ALIYUN_DYPNS_REGION') || 'cn-hangzhou',
    endpoint: env('ALIYUN_DYPNS_ENDPOINT') || DEFAULT_ENDPOINT,
    minutes,
  };
}

export interface AliyunDypnsRequest {
  url: string;
  /** 仅供测试核对签名过程 */
  stringToSign: string;
}

/**
 * 构造 SendSmsVerifyCode 的 RPC 签名 GET 请求。
 * nonce / timestamp 可注入以便单元测试得到确定性签名。
 */
export function buildAliyunDypnsRequest(input: {
  config: AliyunDypnsConfig;
  phone: string;
  nonce?: string;
  timestamp?: string;
}): AliyunDypnsRequest {
  const { config } = input;
  const { scheme, host } = parseEndpoint(config.endpoint);
  const minutes = config.minutes;
  const validSeconds = Math.max(60, (Number(minutes) || 5) * 60);
  const params: Record<string, string> = {
    AccessKeyId: config.accessKeyId,
    Action: ACTION,
    CodeLength: '6',
    CodeType: '1',
    CountryCode: '86',
    Format: 'JSON',
    PhoneNumber: input.phone,
    RegionId: config.region,
    ReturnVerifyCode: 'true',
    SignName: config.signName,
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: input.nonce || crypto.randomUUID(),
    SignatureVersion: '1.0',
    TemplateCode: config.templateCode,
    // ##code## 让阿里云生成验证码；min 需与本地 5 分钟有效期保持一致
    TemplateParam: JSON.stringify({ code: '##code##', min: minutes }),
    Timestamp: input.timestamp || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    ValidTime: String(validSeconds),
    Version: VERSION,
  };

  const canonical = Object.keys(params)
    .sort()
    .map((key) => `${percentEncode(key)}=${percentEncode(params[key])}`)
    .join('&');
  const stringToSign = `GET&${percentEncode('/')}&${percentEncode(canonical)}`;
  const signature = crypto
    .createHmac('sha1', `${config.accessKeySecret}&`)
    .update(stringToSign)
    .digest('base64');

  return {
    url: `${scheme}://${host}/?${canonical}&Signature=${percentEncode(signature)}`,
    stringToSign,
  };
}

interface AliyunDypnsResponse {
  Code?: string;
  Message?: string;
  RequestId?: string;
  Model?: { VerifyCode?: string };
}

/** 调用 SendSmsVerifyCode，返回阿里云生成的真实验证码。 */
export async function sendAliyunDypnsVerifyCode(config: AliyunDypnsConfig, phone: string): Promise<string> {
  const { url } = buildAliyunDypnsRequest({ config, phone });
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  const raw = await res.text();
  let data: AliyunDypnsResponse | null = null;
  try {
    data = JSON.parse(raw) as AliyunDypnsResponse;
  } catch {
    data = null;
  }
  if (!data) {
    const snippet = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    throw new OtpProviderError(
      `HTTP_${res.status}`,
      `短信发送失败：阿里云返回内容无法解析（HTTP ${res.status}）${snippet ? `：${snippet}` : ''}`,
      res.status,
      snippet
    );
  }
  const code = (data.Code || '').trim();
  if (code !== 'OK') {
    const providerMessage = (data.Message || '').trim();
    const requestId = (data.RequestId || '').trim();
    const reqSuffix = requestId ? ` (RequestId=${requestId})` : '';
    throw new OtpProviderError(
      code || `HTTP_${res.status}`,
      `短信发送失败：${code || `HTTP ${res.status}`}${providerMessage ? ` ${providerMessage}` : ''}${reqSuffix}`,
      res.status,
      providerMessage
    );
  }
  const verifyCode = data.Model?.VerifyCode?.trim();
  if (!verifyCode) {
    throw new OtpProviderError(
      'NO_VERIFY_CODE',
      '短信发送失败：阿里云未返回验证码（请确认 ReturnVerifyCode=true 且模板为赠送模板）',
      res.status
    );
  }
  return verifyCode;
}