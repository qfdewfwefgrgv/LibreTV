import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-oauth-'));
process.env.DATA_DIR = dir;

import { SESSION_COOKIE } from '@/lib/auth';
import { closeAccountDb } from '@/lib/account-db';
import { oauthStateNonce, signOAuthState } from '@/lib/oauth';
import { findByUsername } from '@/lib/users';
import { GET } from './[provider]/callback/route';

const prev = {
  id: process.env.WECHAT_APP_ID,
  secret: process.env.WECHAT_APP_SECRET,
};

afterAll(() => {
  closeAccountDb();
  fs.rmSync(dir, { recursive: true, force: true });
  if (prev.id === undefined) delete process.env.WECHAT_APP_ID;
  else process.env.WECHAT_APP_ID = prev.id;
  if (prev.secret === undefined) delete process.env.WECHAT_APP_SECRET;
  else process.env.WECHAT_APP_SECRET = prev.secret;
  globalThis.fetch = originalFetch;
});

const originalFetch = globalThis.fetch;

function wechatFetch(input: RequestInfo | URL): Promise<Response> {
  const url = String(input);
  if (url.includes('/sns/oauth2/access_token')) {
    return Promise.resolve(Response.json({ access_token: 'tok', openid: 'wx-openid-1' }));
  }
  if (url.includes('/sns/userinfo')) {
    return Promise.resolve(Response.json({ nickname: '小明同学' }));
  }
  return Promise.resolve(new Response('missing', { status: 404 }));
}

describe('微信扫码回调', () => {
  it('首次回调建号并登录，再次回调还是同一个账号', async () => {
    process.env.WECHAT_APP_ID = 'wx-app';
    process.env.WECHAT_APP_SECRET = 'wx-secret';
    globalThis.fetch = wechatFetch as typeof fetch;
    const state = signOAuthState('wechat');
    const nonce = oauthStateNonce(state);
    const call = (cookie?: string) =>
      GET(
        new Request(`http://localhost/api/auth/oauth/wechat/callback?code=abc&state=${encodeURIComponent(state)}`, {
          headers: {
            host: 'tv.example.com',
            'x-forwarded-proto': 'https',
            ...(cookie ? { cookie } : {}),
          },
        }),
        { params: Promise.resolve({ provider: 'wechat' }) }
      );

    const unbound = await call();
    expect(unbound.status).toBe(400);

    const first = await call(`ltv_oauth=${nonce}`);
    expect(first.status).toBe(307);
    expect(first.headers.get('location')).toBe('https://tv.example.com/?login=ok');
    expect(first.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
    const created = findByUsername('小明同学');
    expect(created?.role).toBe('user');

    const second = await call(`ltv_oauth=${nonce}`);
    expect(second.status).toBe(400);
    expect(findByUsername('小明同学')?.id).toBe(created?.id);
  });

  it('过期或伪造的 state 不能登录', async () => {
    process.env.WECHAT_APP_ID = 'wx-app';
    process.env.WECHAT_APP_SECRET = 'wx-secret';
    const res = await GET(
      new Request('http://localhost/api/auth/oauth/wechat/callback?code=abc&state=nope'),
      { params: Promise.resolve({ provider: 'wechat' }) }
    );
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('登录已过期');
  });

  it('QQ 登录成功后回到首页并带上成功标记，方便页面提示已登录', async () => {
    process.env.QQ_APP_ID = 'qq-app';
    process.env.QQ_APP_KEY = 'qq-key';
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/oauth2.0/token')) return Response.json({ access_token: 'tok', expires_in: 7776000 });
      if (url.includes('/oauth2.0/me')) return Response.json({ client_id: 'qq-app', openid: 'qq-openid-1' });
      if (url.includes('/user/get_user_info')) return Response.json({ nickname: '小Q' });
      return new Response('missing', { status: 404 });
    }) as typeof fetch;
    const state = signOAuthState('qq');
    const nonce = oauthStateNonce(state);
    const res = await GET(
      new Request(`http://localhost/api/auth/oauth/qq/callback?code=abc&state=${encodeURIComponent(state)}`, {
        headers: {
          host: 'tv.example.com',
          'x-forwarded-proto': 'https',
          cookie: `ltv_oauth=${nonce}`,
        },
      }),
      { params: Promise.resolve({ provider: 'qq' }) }
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://tv.example.com/?login=ok');
    expect(res.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
  });
});
