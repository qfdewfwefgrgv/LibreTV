import { afterEach, describe, expect, it } from 'vitest';
import { oauthStartUrl, readOAuthClient } from './oauth';

const prev = {
  id: process.env.WECHAT_APP_ID,
  secret: process.env.WECHAT_APP_SECRET,
  qq: process.env.QQ_APP_ID,
};

afterEach(() => {
  if (prev.id === undefined) delete process.env.WECHAT_APP_ID;
  else process.env.WECHAT_APP_ID = prev.id;
  if (prev.secret === undefined) delete process.env.WECHAT_APP_SECRET;
  else process.env.WECHAT_APP_SECRET = prev.secret;
  if (prev.qq === undefined) delete process.env.QQ_APP_ID;
  else process.env.QQ_APP_ID = prev.qq;
});

describe('oauthStartUrl', () => {
  it('手机 QQ 带上 display=mobile，让已登录的 QQ 确认', () => {
    process.env.QQ_APP_ID = 'qq-app';
    const url = new URL(
      oauthStartUrl('qq', 'https://dianying.online/api/auth/oauth/qq/callback', 'state-1', {
        mobile: true,
        inWechat: false,
      })
    );
    expect(url.origin + url.pathname).toBe('https://graph.qq.com/oauth2.0/authorize');
    expect(url.searchParams.get('display')).toBe('mobile');
    expect(url.searchParams.get('client_id')).toBe('qq-app');
    expect(url.searchParams.get('redirect_uri')).toBe('https://dianying.online/api/auth/oauth/qq/callback');
  });

  it('微信内打开走当前账号授权，电脑上走官方扫码', () => {
    process.env.WECHAT_APP_ID = 'wx-app';
    const inside = oauthStartUrl('wechat', 'https://dianying.online/cb', 'state-2', {
      mobile: true,
      inWechat: true,
    });
    expect(inside.startsWith('https://open.weixin.qq.com/connect/oauth2/authorize?')).toBe(true);
    expect(inside.endsWith('#wechat_redirect')).toBe(true);
    expect(new URL(inside).searchParams.get('scope')).toBe('snsapi_userinfo');

    const desktop = oauthStartUrl('wechat', 'https://dianying.online/cb', 'state-2', {
      mobile: false,
      inWechat: false,
    });
    expect(desktop.startsWith('https://open.weixin.qq.com/connect/qrconnect?')).toBe(true);
    expect(new URL(desktop).searchParams.get('scope')).toBe('snsapi_login');
  });

  it('从浏览器标识判断是不是手机、是不是微信', () => {
    expect(
      readOAuthClient(new Request('http://localhost/', { headers: { 'user-agent': 'Mozilla/5.0 (iPhone)' } }))
    ).toEqual({ mobile: true, inWechat: false });
    expect(
      readOAuthClient(
        new Request('http://localhost/', { headers: { 'user-agent': 'MicroMessenger iPhone' } })
      )
    ).toEqual({ mobile: true, inWechat: true });
  });
});
