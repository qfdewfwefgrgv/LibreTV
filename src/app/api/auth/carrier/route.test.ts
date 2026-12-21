import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import DypnsClient from '@alicloud/dypnsapi20170525';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAccountDb } from '@/lib/account-db';
import { SESSION_COOKIE, signSessionFor } from '@/lib/auth';
import { CARRIER_COOKIE } from '@/lib/carrier-auth';
import { findByContact, registerUser, toIdentity } from '@/lib/users';
import { POST } from './route';

const origin = 'https://tv.example.com';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-carrier-'));

beforeEach(() => {
  vi.stubEnv('DATA_DIR', dataDir);
  vi.stubEnv('PASSWORD', 'test-deployment-password');
  vi.stubEnv('ALIYUN_ONE_TAP_ACCESS_KEY_ID', 'test-id');
  vi.stubEnv('ALIYUN_ONE_TAP_ACCESS_KEY_SECRET', 'test-secret');
  vi.stubEnv('ALIYUN_ONE_TAP_SCENE_CODE', 'test-scene');
  vi.stubEnv('ALIYUN_ONE_TAP_ORIGIN', origin);
});

afterEach(() => {
  closeAccountDb();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(() => fs.rmSync(dataDir, { recursive: true, force: true }));

let client = 0;
function request(ip: string, body: object, cookie = '', requestOrigin = origin) {
  return POST(new Request(`${origin}/api/auth/carrier`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: requestOrigin, Cookie: cookie, 'X-Forwarded-For': ip },
    body: JSON.stringify(body),
  }));
}

async function carrierSession(ip: string, phone: string, session = '') {
  vi.spyOn(DypnsClient.prototype, 'callApi').mockImplementation(async (params, input) => {
    expect(params.protocol).toBe('HTTPS');
    expect(params.method).toBe('POST');
    if (params.action === 'GetAuthToken') {
      expect(input.query).toEqual({
        SceneCode: 'test-scene', BizType: '1', Origin: origin, Url: `${origin}/`,
      });
      return { statusCode: 200, body: { Code: 'OK', TokenInfo: { AccessToken: 'access', JwtToken: 'jwt' } } };
    }
    expect(params.action).toBe('GetPhoneWithToken');
    expect(input.query).toEqual({ SpToken: 'carrier-proof' });
    return { statusCode: 200, body: { Code: 'OK', Data: { Mobile: phone } } };
  });
  const start = await request(ip, { stage: 'prepare' });
  expect(start.status).toBe(200);
  const body = await start.json();
  expect(body).toMatchObject({ success: true, accessToken: 'access', jwtToken: 'jwt' });
  const challenge = body.challenge as string;
  expect(start.cookies.get(CARRIER_COOKIE)?.value).toBe(challenge);
  const complete = (extra = {}) => request(
    ip, { stage: 'complete', challenge, spToken: 'carrier-proof', ...extra },
    [`${CARRIER_COOKIE}=${challenge}`, session].filter(Boolean).join('; '),
  );
  return { complete };
}

describe('本机号码授权登录', () => {
  it('只使用运营商返回的手机号，新账号登录后能继续使用同一身份', async () => {
    const flow = await carrierSession(`192.0.2.${++client}`, '13900001234');
    const response = await flow.complete({ phone: '13900009876' });
    expect(response.status).toBe(200);
    expect(response.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
    const { user } = await response.json();
    expect(findByContact('sms', '13900001234')?.id).toBe(user.sub);
    expect(findByContact('sms', '13900009876')).toBeNull();
    const another = await carrierSession(`192.0.2.${++client}`, '13900001234');
    expect((await (await another.complete()).json()).user.sub).toBe(user.sub);
  });

  it('拒绝跨站发起和缺少本机挑战的凭证', async () => {
    const provider = vi.spyOn(DypnsClient.prototype, 'callApi').mockRejectedValue(new Error('Unexpected provider request'));
    const ip = `192.0.2.${++client}`;
    expect((await request(ip, { stage: 'prepare' }, '', 'https://other.example')).status).toBe(403);
    expect((await request(ip, { stage: 'complete', challenge: 'forged', spToken: 'carrier-proof' })).status).toBe(400);
    expect(provider).not.toHaveBeenCalled();
  });

  it('已填写手机号的旧账号必须先以该账号登录并完成绑定', async () => {
    const phone = '13900005678';
    const { user: old } = registerUser('legacy-carrier', 'test-password', { channel: 'sms', target: phone });
    if (!old) throw new Error('未能创建测试账号');
    const guest = await carrierSession(`192.0.2.${++client}`, phone);
    expect((await guest.complete()).status).toBe(409);

    const session = signSessionFor(toIdentity(old));
    const binding = await carrierSession(`192.0.2.${++client}`, phone, `${SESSION_COOKIE}=${session.token}`);
    expect((await binding.complete()).status).toBe(200);
    const signedOut = await carrierSession(`192.0.2.${++client}`, phone);
    expect((await (await signedOut.complete()).json()).user.sub).toBe(old.id);
  });
});
