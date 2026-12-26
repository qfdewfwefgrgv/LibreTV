import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-oauth-start-'));
process.env.DATA_DIR = dir;

import { closeAccountDb } from '@/lib/account-db';
import { GET } from './[provider]/route';

afterAll(() => {
  closeAccountDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

const prev = {
  qq: process.env.QQ_APP_ID,
  key: process.env.QQ_APP_KEY,
  origin: process.env.ALIYUN_ONE_TAP_ORIGIN,
  redirect: process.env.OAUTH_REDIRECT_BASE,
};

afterEach(() => {
  vi.unstubAllEnvs();
  if (prev.qq === undefined) delete process.env.QQ_APP_ID;
  else process.env.QQ_APP_ID = prev.qq;
  if (prev.key === undefined) delete process.env.QQ_APP_KEY;
  else process.env.QQ_APP_KEY = prev.key;
  if (prev.origin === undefined) delete process.env.ALIYUN_ONE_TAP_ORIGIN;
  else process.env.ALIYUN_ONE_TAP_ORIGIN = prev.origin;
  if (prev.redirect === undefined) delete process.env.OAUTH_REDIRECT_BASE;
  else process.env.OAUTH_REDIRECT_BASE = prev.redirect;
});

describe('QQ 扫码登录入口', () => {
  it('从 www 发起时，校验 Cookie 要能带到主域回调地址', async () => {
    process.env.QQ_APP_ID = 'qq-app';
    process.env.QQ_APP_KEY = 'qq-key';
    vi.stubEnv('ALIYUN_ONE_TAP_ORIGIN', 'https://dianying.online');
    vi.stubEnv('OAUTH_REDIRECT_BASE', 'https://dianying.online');
    const res = await GET(
      new Request('https://www.dianying.online/api/auth/oauth/qq?mode=qr', {
        headers: {
          host: 'www.dianying.online',
          'x-forwarded-proto': 'https',
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0',
        },
      }),
      { params: Promise.resolve({ provider: 'qq' }) }
    );
    expect(res.status).toBe(307);
    const cookie = res.headers.get('set-cookie') || '';
    expect(cookie).toContain('ltv_oauth=');
    expect(cookie.toLowerCase()).toContain('domain=.dianying.online');
  });

  it('手机打开 QQ 扫码时跳到官方手机确认页', async () => {
    process.env.QQ_APP_ID = 'qq-app';
    process.env.QQ_APP_KEY = 'qq-key';
    const res = await GET(
      new Request('https://dianying.online/api/auth/oauth/qq?mode=qr', {
        headers: {
          host: 'dianying.online',
          'x-forwarded-proto': 'https',
          'user-agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/151.0.0.0 Mobile Safari/537.36',
        },
      }),
      { params: Promise.resolve({ provider: 'qq' }) }
    );
    expect(res.status).toBe(307);
    const location = res.headers.get('location') || '';
    expect(location.startsWith('https://graph.qq.com/oauth2.0/authorize?')).toBe(true);
    expect(location).toContain('display=mobile');
  });

  it('扫码落地页带着凭证去 QQ 确认，确认后能回到原设备', async () => {
    process.env.QQ_APP_ID = 'qq-app';
    process.env.QQ_APP_KEY = 'qq-key';
    const { issueScanTicket } = await import('@/lib/scan-ticket');
    const issued = issueScanTicket('qq');
    const res = await GET(
      new Request(`https://dianying.online/api/auth/oauth/qq?scanTicket=${issued.ticket}`, {
        headers: {
          host: 'dianying.online',
          'x-forwarded-proto': 'https',
          'user-agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/151.0.0.0 Mobile Safari/537.36',
        },
      }),
      { params: Promise.resolve({ provider: 'qq' }) }
    );
    expect(res.status).toBe(307);
    const location = res.headers.get('location') || '';
    expect(location).toContain('display=mobile');
    const state = new URL(location).searchParams.get('state') || '';
    const { oauthStateScanTicket } = await import('@/lib/oauth');
    expect(oauthStateScanTicket(state)).toBe(issued.ticket);
  });
});

