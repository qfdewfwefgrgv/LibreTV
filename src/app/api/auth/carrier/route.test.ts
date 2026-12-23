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
    expect(params.action === 'GetPhoneWithToken');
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
  const confirm = (extra: Record<string, unknown> = {}, confirmCookies = cookies) =>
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

  it('取号阶段只返回前3位和后4位，用户输入中间4位核验通过后直接以访客身份登录且不暴露库内账号', async () => {
    const flow = await carrierSession(`192.0.2.${++client}`, '13945671234');
    expect((await flow.confirm({ middle4: '4567' })).status).toBe(409);

    const preview = await flow.complete();
    expect(preview.status).toBe(200);
    expect(preview.cookies.get(SESSION_COOKIE)).toBeUndefined();
    expect(preview.cookies.get(DEVICE_COOKIE)).toBeUndefined();
    expect(await preview.json()).toEqual({
      success: true,
      maskedPhone: '139****1234',
      prefix: '139',
      suffix: '1234',
      action: 'login',
    });
    expect(findByContact('sms', '13945671234')).toBeNull();
    expect((await flow.complete()).status).toBe(409);

    // 未填或填错中间 4 位时拒绝登录，但允许用户继续重试
    const missing = await flow.confirm({});
    expect(missing.status).toBe(400);
    expect(missing.cookies.get(SESSION_COOKIE)).toBeUndefined();

    const wrong = await flow.confirm({ middle4: '0000' });
    expect(wrong.status).toBe(400);
    expect(wrong.cookies.get(SESSION_COOKIE)).toBeUndefined();

    // 填对中间 4 位后直接以访客身份登录，不写入或接管普通用户账号，且清理设备 Cookie
    const response = await flow.confirm({ middle4: '4567', phone: '13900009876' });
    expect(response.status).toBe(200);
    expect(response.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
    expect(response.cookies.get(DEVICE_COOKIE)?.maxAge).toBe(0);
    expect(await response.json()).toEqual({
      success: true,
      user: { sub: 'guest', username: '访客', role: 'guest' },
    });
    expect(findByContact('sms', '13945671234')).toBeNull();
    expect(findByContact('sms', '13900009876')).toBeNull();
    expect((await flow.confirm({ middle4: '4567' })).status).toBe(400);
  });

  it('中间 4 位连续输错超过上限后立即作废本次授权挑战', async () => {
    const flow = await carrierSession(`192.0.2.${++client}`, '13988771234');
    expect((await flow.complete()).status).toBe(200);
    for (let i = 0; i < 5; i++) {
      expect((await flow.confirm({ middle4: '1111' })).status).toBe(400);
    }
    // 挑战已失效，再填正确数字也不能通过
    expect((await flow.confirm({ middle4: '8877' })).status).toBe(400);
  });

  it('即使手机号已绑定已有账号，未登录态下本机核验也只以访客身份进入，避免越权访问他人账号', async () => {
    const phone = '13955665678';
    const { user: old } = registerUser('legacy-carrier', 'test-password', { channel: 'sms', target: phone });
    if (!old) throw new Error('未能创建测试账号');

    const flow = await carrierSession(`192.0.2.${++client}`, phone);
    expect((await flow.complete()).status).toBe(200);
    const res = await flow.confirm({ middle4: '5566' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      user: { sub: 'guest', username: '访客', role: 'guest' },
    });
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
    expect((await flow.confirm({ middle4: '0000' }, '')).status).toBe(400);
    const switched = signSessionFor({ sub: 'other', username: 'other', role: 'user' });
    expect((await flow.confirm({ middle4: '0000' }, `${CARRIER_COOKIE}=${flow.challenge}; ${SESSION_COOKIE}=${switched.token}`)).status).toBe(400);
    expect((await flow.cancel()).status).toBe(200);
    expect((await flow.confirm({ middle4: '0000' })).status).toBe(400);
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
    expect((await flow.confirm({ middle4: '0000' })).status).toBe(400);
    expect(flow.provider.mock.calls.map(([params]) => params.action)).toEqual(['GetAuthToken', 'GetPhoneWithToken']);
  });

  it('已登录普通用户核验中间 4 位后可将手机号绑定到自己当前账号', async () => {
    const phone = '13922334455';
    const { user: activeUser } = registerUser('bind-user', 'test-password');
    if (!activeUser) throw new Error('未能创建测试账号');
    const token = signSessionFor(toIdentity(activeUser)).token;

    const flow = await carrierSession(`192.0.2.${++client}`, phone, `${SESSION_COOKIE}=${token}`);
    const preview = await flow.complete();
    expect(preview.status).toBe(200);
    expect(await preview.json()).toEqual({
      success: true,
      maskedPhone: '139****4455',
      prefix: '139',
      suffix: '4455',
      action: 'bind',
    });

    const res = await flow.confirm({ middle4: '2233' });
    expect(res.status).toBe(200);
    expect((await res.json()).user.sub).toBe(activeUser.id);
    expect(findByContact('sms', phone)?.id).toBe(activeUser.id);
  });

  it('管理员或开发者已登录时在发起阶段即被拒绝，且不会调用运营商接口', async () => {
    const provider = vi.spyOn(DypnsClient.prototype, 'callApi').mockRejectedValue(new Error('Unexpected provider request'));
    const admin = ensureAdmin();
    if (!admin) throw new Error('未能创建测试管理员');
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
