import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import DypnsClient, { GetAuthTokenRequest, GetPhoneWithTokenRequest } from '@alicloud/dypnsapi20170525';
import { $OpenApiUtil } from '@alicloud/openapi-core';
import { getSessionSecret } from './auth';

const ENDPOINT = 'dypnsapi.aliyuncs.com';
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

function createCarrierClient(config: CarrierConfig): DypnsClient {
  return new DypnsClient(new $OpenApiUtil.Config({
    endpoint: ENDPOINT,
    accessKeyId: config.accessKeyId,
    accessKeySecret: config.accessKeySecret,
    connectTimeout: 5_000,
    readTimeout: 10_000,
  }));
}

export async function prepareCarrierLogin(config: CarrierConfig) {
  const client = createCarrierClient(config);
  const { body } = await client.getAuthToken(new GetAuthTokenRequest({
    url: `${config.origin}/`,
    origin: config.origin,
    sceneCode: config.sceneCode,
    bizType: 1,
  }));
  if (body?.code !== 'OK') throw new Error('号码认证未完成，请重新授权');
  const { accessToken, jwtToken } = body.tokenInfo ?? {};
  if (typeof accessToken !== 'string' || !accessToken || typeof jwtToken !== 'string' || !jwtToken) {
    throw new Error('号码认证服务未返回授权凭证');
  }
  return { accessToken, jwtToken };
}

export async function verifyCarrierPhone(config: CarrierConfig, spToken: string): Promise<string> {
  const client = createCarrierClient(config);
  const { body } = await client.getPhoneWithToken(new GetPhoneWithTokenRequest({ spToken }));
  if (body?.code !== 'OK') throw new Error('号码认证未完成，请重新授权');
  const phone = String(body.data?.mobile ?? '');
  if (!/^1[3-9]\d{9}$/.test(phone)) throw new Error('号码认证服务没有返回有效手机号');
  return phone;
}
