import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { getSessionSecret } from './auth';
import { percentEncode } from './aliyun-sms';

const ENDPOINT = 'https://dypnsapi.aliyuncs.com/';
export const CARRIER_COOKIE = 'libretv_carrier_auth';
export const CARRIER_CHALLENGE_SECONDS = 300;
const CHALLENGE_PATTERN = /^[a-f0-9-]{36}\.\d+\.[A-Za-z0-9_=-]+$/;

export function carrierAuthConfig() {
  const accessKeyId = process.env.ALIYUN_ONE_TAP_ACCESS_KEY_ID?.trim();
  const accessKeySecret = process.env.ALIYUN_ONE_TAP_ACCESS_KEY_SECRET?.trim();
  const sceneCode = process.env.ALIYUN_ONE_TAP_SCENE_CODE?.trim();
  const origin = process.env.ALIYUN_ONE_TAP_ORIGIN?.trim();
  if (!accessKeyId || !accessKeySecret || !sceneCode || !origin) return null;
  try {
    const site = new URL(origin);
    if (site.protocol !== 'https:' || site.origin !== origin) return null;
    return { accessKeyId, accessKeySecret, sceneCode, origin };
  } catch {
    return null;
  }
}

export function carrierAuthAvailable(): boolean {
  return Boolean(carrierAuthConfig() &&
    existsSync(join(process.cwd(), 'public', 'vendor', 'numberAuth-web-sdk.js')));
}

type CarrierConfig = NonNullable<ReturnType<typeof carrierAuthConfig>>;

function signChallenge(nonce: string): string {
  return createHmac('sha256', getSessionSecret()).update(`carrier:${nonce}`).digest('base64url');
}

export function issueCarrierChallenge(): string {
  const nonce = `${randomUUID()}.${Date.now() + CARRIER_CHALLENGE_SECONDS * 1000}`;
  return `${nonce}.${signChallenge(nonce)}`;
}

export function verifyCarrierChallenge(value: unknown, saved: string | null): boolean {
  if (typeof value !== 'string' || value.length > 128 || value !== saved || !CHALLENGE_PATTERN.test(value)) return false;
  const lastDot = value.lastIndexOf('.');
  const nonce = value.slice(0, lastDot);
  if (Number(nonce.slice(nonce.indexOf('.') + 1)) <= Date.now()) return false;
  const actual = Buffer.from(value.slice(lastDot + 1));
  const expected = Buffer.from(signChallenge(nonce));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function requestAliyun(
  config: CarrierConfig,
  action: 'GetAuthToken' | 'GetPhoneWithToken',
  input: Record<string, string>,
) {
  const params: Record<string, string> = {
    AccessKeyId: config.accessKeyId,
    Action: action,
    Format: 'JSON',
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: randomUUID(),
    SignatureVersion: '1.0',
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    Version: '2017-05-25',
    ...input,
  };
  const canonical = Object.keys(params).sort()
    .map((key) => `${percentEncode(key)}=${percentEncode(params[key])}`).join('&');
  const inputToSign = `POST&${percentEncode('/')}&${percentEncode(canonical)}`;
  const signature = createHmac('sha1', `${config.accessKeySecret}&`).update(inputToSign).digest('base64');
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `${canonical}&Signature=${percentEncode(signature)}`,
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('号码认证服务暂时不可用');
  const result = await response.json() as {
    Code?: string;
    TokenInfo?: { AccessToken?: string; JwtToken?: string };
    Data?: { Mobile?: string | number };
  } | null;
  if (result?.Code !== 'OK') throw new Error('号码认证未完成，请重新授权');
  return result;
}

export async function prepareCarrierLogin(config: CarrierConfig) {
  const result = await requestAliyun(config, 'GetAuthToken', {
    Url: `${config.origin}/`,
    Origin: config.origin,
    SceneCode: config.sceneCode,
    BizType: '1',
  });
  const accessToken = result.TokenInfo?.AccessToken;
  const jwtToken = result.TokenInfo?.JwtToken;
  if (typeof accessToken !== 'string' || !accessToken || typeof jwtToken !== 'string' || !jwtToken) {
    throw new Error('号码认证服务未返回授权凭证');
  }
  return { accessToken, jwtToken };
}

export async function verifyCarrierPhone(config: CarrierConfig, spToken: string): Promise<string> {
  const { Data } = await requestAliyun(config, 'GetPhoneWithToken', { SpToken: spToken });
  const phone = String(Data?.Mobile ?? '');
  if (!/^1[3-9]\d{9}$/.test(phone)) throw new Error('号码认证服务没有返回有效手机号');
  return phone;
}
