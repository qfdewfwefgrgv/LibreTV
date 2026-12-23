import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import DypnsClient from '@alicloud/dypnsapi20170525';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAccountDb } from '@/lib/account-db';
import { DEVICE_COOKIE, SESSION_COOKIE, signSessionFor } from '@/lib/auth';
import { CARRIER_COOKIE } from '@/lib/carrier-auth';
import { findByContact, ensureAdmin, registerUser, toIdentity } from '@/lib/users';
import { GET as getStatus } from '../../status/route';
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

async function carrierSession(ip: string, phone: string, session = '', beforePhone?: () => Promise<void>) {
  const provider = vi.spyOn(DypnsClient.prototype, 'callApi').mockImplementation(async (params, input) => {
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
    await beforePhone?.();
    return { statusCode: 200, body: { Code: 'OK', Data: { Mobile: phone } } };
  });
  const start = await request(ip, { stage: 'prepare' }, session);
  expect(start.status).toBe(200);
  const body = await start.json();
  expect(body).toMatchObject({ success: true, accessToken: 'access', jwtToken: 'jwt' });
  const challenge = body.challenge as string;
  expect(start.cookies.get(CARRIER_COOKIE)?.value).toBe(challenge);
  const cookies = [`${CARRIER_COOKIE}=${challenge}`, session].filter(Boolean).join('; ');
  const complete = () => request(ip, { stage: 'complete', challenge, spToken: 'carrier-proof' }, cookies);
  const confirm = (extra = {}, confirmCookies = cookies) =>
    request(ip, { stage: 'confirm', challenge, ...extra }, confirmCookies);
  const cancel = () => request(ip, { stage: 'cancel', challenge }, cookies);
  return { complete, confirm, cancel, provider, challenge };
}

describe('本机号码授权登录', () => {
  it('公开配置的授权域名，供其他域名引导用户前往正确的入口', async () => {
    const alternateOrigin = 'https://www.tv.example.com';
    const status = await getStatus(new Request(`${alternateOrigin}/api/status`));
    expect((await status.json()).authCapabilities).toMatchObject({ carrier: true, carrierOrigin: origin });
    const response = await request(`192.0.2.${++client}`, { stage: 'prepare' }, '', alternateOrigin);
    expect(response.status).toBe(403);
  });

  it('取号阶段只返回脱敏号码，确认后才注册并使用运营商号码登录', async () => {
    const flow = await carrierSession(`192.0.2.${++client}`, '13900001234');
    expect((await flow.confirm()).status).toBe(409);
    const preview = await flow.complete();
    expect(preview.status).toBe(200);
    expect(preview.cookies.get(SESSION_COOKIE)).toBeUndefined();
    expect(preview.cookies.get(DEVICE_COOKIE)).toBeUndefined();
    expect(await preview.json()).toEqual({ success: true, maskedPhone: '139****1234', action: 'login' });
    expect(findByContact('sms', '13900001234')).toBeNull();
    expect((await flow.complete()).status).toBe(409);

    const response = await flow.confirm({ phone: '13900009876' });
    expect(response.status).toBe(200);
    expect(response.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
    const { user } = await response.json();
    expect(findByContact('sms', '13900001234')?.id).toBe(user.sub);
    expect(findByContact('sms', '13900009876')).toBeNull();
    expect((await flow.confirm()).status).toBe(400);
    const another = await carrierSession(`192.0.2.${++client}`, '13900001234');
    expect((await another.complete()).status).toBe(200);
    expect((await (await another.confirm()).json()).user.sub).toBe(user.sub);
  });

  it('拒绝跨站发起和缺少本机挑战的凭证', async () => {
    const provider = vi.spyOn(DypnsClient.prototype, 'callApi').mockRejectedValue(new Error('Unexpected provider request'));
    const ip = `192.0.2.${++client}`;
    expect((await request(ip, { stage: 'prepare' }, '', 'https://other.example')).status).toBe(403);
    expect((await request(ip, { stage: 'complete', challenge: 'forged', spToken: 'carrier-proof' })).status).toBe(400);
    expect(provider).not.toHaveBeenCalled();
  });

  it('拒绝其他会话或浏览器确认，取消后不能再确认', async () => {
    const phone = '13900001122';
    const flow = await carrierSession(`192.0.2.${++client}`, phone);
    expect((await flow.complete()).status).toBe(200);
    expect((await flow.confirm({}, '')).status).toBe(400);
    const switched = signSessionFor({ sub: 'other', username: 'other', role: 'user' });
    expect((await flow.confirm({}, `${CARRIER_COOKIE}=${flow.challenge}; ${SESSION_COOKIE}=${switched.token}`)).status).toBe(400);
    expect((await flow.cancel()).status).toBe(200);
    expect((await flow.confirm()).status).toBe(400);
    expect(findByContact('sms', phone)).toBeNull();
  });

  it('运营商请求进行中可取消，同一挑战不能并行取号', async () => {
    let release = () => {};
    let started = () => {};
    const waiting = new Promise<void>((resolve) => { started = resolve; });
    const providerPhone = new Promise<void>((resolve) => { release = resolve; });
    const flow = await carrierSession(`192.0.2.${++client}`, '13900003344', '', async () => {
      started();
      await providerPhone;
    });
    const pending = flow.complete();
    await waiting;
    expect((await flow.complete()).status).toBe(409);
    expect((await flow.cancel()).status).toBe(200);
    release();
    expect((await pending).status).toBe(400);
    expect((await flow.confirm()).status).toBe(400);
    expect(flow.provider.mock.calls.map(([params]) => params.action)).toEqual(['GetAuthToken', 'GetPhoneWithToken']);
  });

  it('已填写手机号的旧普通账号经运营商核验后自动关联并登录', async () => {
    const phone = '13900005678';
    const { user: old } = registerUser('legacy-carrier', 'test-password', { channel: 'sms', target: phone });
    if (!old) throw new Error('未能创建测试账号');
    const guest = await carrierSession(`192.0.2.${++client}`, phone);
    expect((await guest.complete()).status).toBe(200);
    const res = await guest.confirm();
    expect(res.status).toBe(200);
    expect((await res.json()).user.sub).toBe(old.id);

    const signedOut = await carrierSession(`192.0.2.${++client}`, phone);
    expect((await signedOut.complete()).status).toBe(200);
    expect((await (await signedOut.confirm()).json()).user.sub).toBe(old.id);
  });

  it('管理员或开发者已登录时在发起阶段即被拒绝，且不会调用运营商接口', async () => {
    const provider = vi.spyOn(DypnsClient.prototype, 'callApi').mockRejectedValue(new Error('Unexpected provider request'));
    const admin = ensureAdmin();
    const adminSession = signSessionFor(toIdentity(admin)).token;
    const response = await request(
      `192.0.2.${++client}`,
      { stage: 'prepare' },
      `${SESSION_COOKIE}=${adminSession}`
    );
    expect(response.status).toBe(403);
    expect(provider).not.toHaveBeenCalled();
  });
});
