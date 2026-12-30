import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import DypnsClient from '@alicloud/dypnsapi20170525';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAccountDb, updateUserRole } from '@/lib/account-db';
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
  const complete = (overrideCookies = cookies) =>
    request(ip, { stage: 'complete', challenge, spToken: 'carrier-proof' }, overrideCookies);
  const cancel = () => request(ip, { stage: 'cancel', challenge }, cookies);
  return { complete, cancel, provider, challenge };
}

describe('本机号码授权登录', () => {
  it('公开配置的授权域名，供其他域名引导用户前往正确的入口', async () => {
    const alternateOrigin = 'https://www.tv.example.com';
    const status = await getStatus(new Request(`${alternateOrigin}/api/status`));
    expect((await status.json()).authCapabilities).toMatchObject({ carrier: true, carrierOrigin: origin });
    const response = await request(`192.0.2.${++client}`, { stage: 'prepare' }, '', alternateOrigin);
    expect(response.status).toBe(403);
  });

  it('首次本机授权一步自动建号并以普通用户身份登录，且不允许重放同一挑战', async () => {
    const phone = '13945671234';
    const flow = await carrierSession(`192.0.2.${++client}`, phone);

    const response = await flow.complete();
    expect(response.status).toBe(200);
    expect(response.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
    expect(response.cookies.get(DEVICE_COOKIE)?.maxAge).toBe(0);
    expect(response.cookies.get(CARRIER_COOKIE)?.maxAge).toBe(0);

    const data = await response.json();
    expect(data.success).toBe(true);
    expect(data.user.role).toBe('user');
    expect(data.user.sub).toBeTruthy();
    expect(findByContact('sms', phone)?.id).toBe(data.user.sub);

    // 同一挑战不能重复提交
    expect((await flow.complete()).status).toBe(400);
  });

  it('手机号已绑定普通用户账号时，本机授权一步自动关联并登录该普通账号', async () => {
    const phone = '13955665678';
    const { user: old } = registerUser('legacy-carrier', 'test-password', { channel: 'sms', target: phone });
    if (!old) throw new Error('未能创建测试账号');

    const flow = await carrierSession(`192.0.2.${++client}`, phone);
    const res = await flow.complete();
    expect(res.status).toBe(200);
    expect(res.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
    const data = await res.json();
    expect(data.user.sub).toBe(old.id);
    expect(data.user.username).toBe('legacy-carrier');
    expect(data.user.role).toBe('user');
  });

  it('手机号属于管理员账号时严格拒绝本机一键登录，防止绕过管理员密码入口', async () => {
    const phone = '13966778899';
    const { user: promoted } = registerUser('carrier-admin', 'test-password', { channel: 'sms', target: phone });
    if (!promoted) throw new Error('未能创建测试账号');
    updateUserRole(promoted.id, 'admin');

    const flow = await carrierSession(`192.0.2.${++client}`, phone);
    const res = await flow.complete();
    expect(res.status).toBe(403);
    expect(res.cookies.get(SESSION_COOKIE)).toBeUndefined();
  });

  it('拒绝跨站发起和缺少本机挑战的凭证', async () => {
    const provider = vi.spyOn(DypnsClient.prototype, 'callApi').mockRejectedValue(new Error('Unexpected provider request'));
    const ip = `192.0.2.${++client}`;
    expect((await request(ip, { stage: 'prepare' }, '', 'https://other.example')).status).toBe(403);
    expect((await request(ip, { stage: 'complete', challenge: 'forged', spToken: 'carrier-proof' })).status).toBe(400);
    expect(provider).not.toHaveBeenCalled();
  });

  it('拒绝其他会话或浏览器提交，取消后不能再完成登录', async () => {
    const phone = '13900001122';
    const flow = await carrierSession(`192.0.2.${++client}`, phone);
    expect((await flow.complete('')).status).toBe(400);
    const switched = signSessionFor({ sub: 'other', username: 'other', role: 'user' });
    expect((await flow.complete(`${CARRIER_COOKIE}=${flow.challenge}; ${SESSION_COOKIE}=${switched.token}`)).status).toBe(400);
    expect((await flow.cancel()).status).toBe(200);
    expect((await flow.complete()).status).toBe(400);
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
    expect(findByContact('sms', '13900003344')).toBeNull();
    expect(flow.provider.mock.calls.map(([params]) => params.action)).toEqual(['GetAuthToken', 'GetPhoneWithToken']);
  });

  it('已登录普通用户一步授权后可将手机号绑定到自己当前账号', async () => {
    const phone = '13922334455';
    const { user: activeUser } = registerUser('bind-user', 'test-password');
    if (!activeUser) throw new Error('未能创建测试账号');
    const token = signSessionFor(toIdentity(activeUser)).token;

    const flow = await carrierSession(`192.0.2.${++client}`, phone, `${SESSION_COOKIE}=${token}`);
    const res = await flow.complete();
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
