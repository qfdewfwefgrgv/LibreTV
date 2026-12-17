import crypto from 'node:crypto';

/**
 * 阿里云短信服务 Dysmsapi / 2017-05-25 / SendSms 自签名请求。
 * 采用官方当前推荐的 V3 签名机制 ACS3-HMAC-SHA256，不依赖任何 SDK。
 * 参考：https://help.aliyun.com/zh/sdk/product-overview/v3-request-structure-and-signature
 */

const ALGORITHM = 'ACS3-HMAC-SHA256';
const VERSION = '2017-05-25';
const DEFAULT_ENDPOINT = 'dysmsapi.aliyuncs.com';
/** 空请求体的 SHA256，官方文档固定值 */
const EMPTY_BODY_HASH = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export interface AliyunSmsConfig {
  accessKeyId: string;
  accessKeySecret: string;
  signName: string;
  templateCode: string;
  endpoint: string;
  /** 模板里验证码变量名，阿里云模板形如 ${code} */
  codeParam: string;
  /** 双变量模板里「有效分钟数」的变量名 */
  minutesParam: string;
  /** 留空表示模板只有验证码一个变量 */
  minutes?: string;
  /** 使用 STS 临时凭证时才需要 */
  securityToken?: string;
}

function env(...names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

/** 读取环境变量；四项必填缺任意一项就当作未配置（验证码退回日志模式）。 */
export function readAliyunSmsConfig(): AliyunSmsConfig | null {
  const accessKeyId = env('ALIYUN_SMS_ACCESS_KEY_ID', 'ALIYUN_ACCESS_KEY_ID');
  const accessKeySecret = env('ALIYUN_SMS_ACCESS_KEY_SECRET', 'ALIYUN_ACCESS_KEY_SECRET');
  const signName = env('ALIYUN_SMS_SIGN_NAME');
  const templateCode = env('ALIYUN_SMS_TEMPLATE_CODE', 'ALIYUN_SMS_TEMPLATE_ID');
  if (!accessKeyId || !accessKeySecret || !signName || !templateCode) return null;
  return {
    accessKeyId,
    accessKeySecret,
    signName,
    templateCode,
    endpoint: env('ALIYUN_SMS_ENDPOINT') || DEFAULT_ENDPOINT,
    codeParam: env('ALIYUN_SMS_CODE_PARAM') || 'code',
    minutesParam: env('ALIYUN_SMS_MINUTES_PARAM') || 'min',
    minutes: env('ALIYUN_SMS_TEMPLATE_MINUTES'),
    securityToken: env('ALIYUN_SMS_SECURITY_TOKEN'),
  };
}

/** 按模板变量名生成 TemplateParam 的 JSON 字符串。阿里云要求变量个数与模板一致。 */
export function buildAliyunTemplateParam(config: AliyunSmsConfig, code: string): string {
  const params: Record<string, string> = { [config.codeParam]: code };
  if (config.minutes) params[config.minutesParam] = config.minutes;
  return JSON.stringify(params);
}

/** 允许显式写 http://（例如 VPC 内网地址或自测 mock），默认 https。 */
export function parseEndpoint(endpoint: string): { scheme: 'http' | 'https'; host: string } {
  const match = /^(https?):\/\/(.+?)\/?$/i.exec(endpoint);
  if (match) return { scheme: match[1].toLowerCase() as 'http' | 'https', host: match[2] };
  return { scheme: 'https', host: endpoint.replace(/\/$/, '') };
}

/** RFC3986 编码：空格 -> %20、* -> %2A，其余非 [A-Za-z0-9-_.~] 用大写十六进制。 */
export function percentEncode(value: string): string {
  return encodeURIComponent(value)
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/\+/g, '%20')
    .replace(/%7E/g, '~');
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export interface AliyunSmsRequest {
  url: string;
  headers: Record<string, string>;
  /** 仅供测试核对签名过程 */
  canonicalRequest: string;
}

/**
 * 构造 SendSms 的 V3 签名请求。业务参数放 query，请求体为空。
 * date / nonce 可注入以便单元测试得到确定性结果。
 */
export function buildAliyunSmsRequest(input: {
  config: AliyunSmsConfig;
  phone: string;
  templateParam: string;
  date?: string;
  nonce?: string;
}): AliyunSmsRequest {
  const { config } = input;
  const { scheme, host } = parseEndpoint(config.endpoint);
  const params: Record<string, string> = {
    PhoneNumbers: input.phone,
    SignName: config.signName,
    TemplateCode: config.templateCode,
  };
  if (input.templateParam) params.TemplateParam = input.templateParam;

  const canonicalQuery = Object.keys(params)
    .sort()
    .map((key) => `${percentEncode(key)}=${percentEncode(params[key])}`)
    .join('&');

  const headers: Record<string, string> = {
    host,
    'x-acs-action': 'SendSms',
    'x-acs-content-sha256': EMPTY_BODY_HASH,
    'x-acs-date': input.date || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    'x-acs-signature-nonce': input.nonce || crypto.randomUUID(),
    'x-acs-version': VERSION,
  };
  if (config.securityToken) headers['x-acs-security-token'] = config.securityToken;

  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((name) => `${name}:${headers[name].trim()}\n`).join('');
  const signedHeaders = names.join(';');
  const canonicalRequest = ['POST', '/', canonicalQuery, canonicalHeaders, signedHeaders, EMPTY_BODY_HASH].join('\n');
  const stringToSign = `${ALGORITHM}\n${sha256Hex(canonicalRequest)}`;
  const signature = crypto.createHmac('sha256', config.accessKeySecret).update(stringToSign, 'utf8').digest('hex');
  headers.Authorization = `${ALGORITHM} Credential=${config.accessKeyId},SignedHeaders=${signedHeaders},Signature=${signature}`;

  return {
    url: `${scheme}://${host}/?${canonicalQuery}`,
    headers,
    canonicalRequest,
  };
}
