import { afterEach, describe, expect, it, vi } from 'vitest';
import { exchangeOAuthCode, oauthStateScanTicket, oauthStartUrl, readOAuthClient, signOAuthState } from './oauth';
import { publicOrigin } from './session-attach';

const prev = {
  id: process.env.WECHAT_APP_ID,
  secret: process.env.WECHAT_APP_SECRET,
  qq: process.env.QQ_APP_ID,
};

afterEach(() => {
  vi.unstubAllGlobals();
  if (prev.id === undefined) delete process.env.WECHAT_APP_ID;
  else process.env.WECHAT_APP_ID = prev.id;
  if (prev.secret === undefined) delete process.env.WECHAT_APP_SECRET;
  else process.env.WECHAT_APP_SECRET = prev.secret;
  if (prev.qq === undefined) delete process.env.QQ_APP_ID;
  else process.env.QQ_APP_ID = prev.qq;
});

describe('exchangeOAuthCode · QQ 错误原因', () => {
  it('token 接口返回错误 JSON 时带上 QQ 的 error_description，而不是含糊的“没有返回登录身份”', async () => {
    process.env.QQ_APP_ID = 'qq-app';
    process.env.QQ_APP_KEY = 'qq-key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 100010, error_description: 'redirect uri is illegal' }), { status: 200 }))
    );
    await expect(exchangeOAuthCode('qq', 'bad-code', 'https://dianying.online/api/auth/oauth/qq/callback')).rejects.toThrow(
      'redirect uri is illegal'
    );
  });

  it('me 接口返回 openid 时正常返回身份（同时兼容 JSON 与查询串）', async () => {
    process.env.QQ_APP_ID = 'qq-app';
    process.env.QQ_APP_KEY = 'qq-key';
    const seen: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        seen.push(url);
        if (url.includes('/oauth2.0/token')) return new Response(JSON.stringify({ access_token: 'at-json-1', expires_in: 7776000 }), { status: 200 });
        if (url.includes('/oauth2.0/me')) return new Response(JSON.stringify({ client_id: 'qq-app', openid: 'oid-json-1' }), { status: 200 });
        return new Response(JSON.stringify({ nickname: '小Q' }), { status: 200 });
      })
    );
    await expect(
      exchangeOAuthCode('qq', 'good-code', 'https://dianying.online/api/auth/oauth/qq/callback')
    ).resolves.toEqual({ openid: 'oid-json-1', name: '小Q' });
    expect(seen[0]).toContain('fmt=json');
    expect(seen[1]).toContain('fmt=json');
  });

  it('publicOrigin 优先采用 OAUTH_REDIRECT_BASE，避免被伪造 Host 头劫持回调地址', () => {
    vi.stubEnv('OAUTH_REDIRECT_BASE', 'https://dianying.online');
    try {
      const req = new Request('http://127.0.0.1:3000/api/auth/oauth/qq', {
        headers: { 'x-forwarded-host': 'evil.example.com', 'x-forwarded-proto': 'https' },
      });
      expect(publicOrigin(req)).toBe('https://dianying.online');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('未单独配置 OAUTH_REDIRECT_BASE 时，从主域 www 别名发起的 OAuth 回调自动归一到主域 HTTPS 源', () => {
    vi.stubEnv('OAUTH_REDIRECT_BASE', '');
    vi.stubEnv('ALIYUN_ONE_TAP_ORIGIN', 'https://dianying.online');
    try {
      const wwwReq = new Request('http://127.0.0.1:8080/api/auth/oauth/qq', {
        headers: { host: 'www.dianying.online', 'x-forwarded-proto': 'https' },
      });
      expect(publicOrigin(wwwReq)).toBe('https://dianying.online');

      const httpApexReq = new Request('http://127.0.0.1:8080/api/auth/oauth/qq', {
        headers: { host: 'dianying.online' },
      });
      expect(publicOrigin(httpApexReq)).toBe('https://dianying.online');

      const localReq = new Request('http://127.0.0.1:8080/api/auth/oauth/qq', {
        headers: { host: 'localhost:8080' },
      });
      expect(publicOrigin(localReq)).toBe('http://localhost:8080');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('即使没配回调环境变量，主域 Host 也不能被改写成别的站点', () => {
    vi.stubEnv('OAUTH_REDIRECT_BASE', '');
    vi.stubEnv('ALIYUN_ONE_TAP_ORIGIN', '');
    try {
      const req = new Request('http://127.0.0.1:8080/api/auth/oauth/qq', {
        headers: { host: 'dianying.online', 'x-forwarded-host': 'evil.example.com', 'x-forwarded-proto': 'http' },
      });
      expect(publicOrigin(req)).toBe('https://dianying.online');
    } finally {
      vi.unstubAllEnvs();
    }
  });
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
    ).toEqual({ mobile: true, inWechat: false, inApp: false });
    expect(
      readOAuthClient(
        new Request('http://localhost/', { headers: { 'user-agent': 'MicroMessenger iPhone' } })
      )
    ).toEqual({ mobile: true, inWechat: true, inApp: false });
  });

  it('LibreTV 应用内 QQ 授权走网页密码登录页，避免 WebView 打开 wtloginmqq 失败', () => {
    process.env.QQ_APP_ID = 'qq-app';
    const url = new URL(
      oauthStartUrl('qq', 'https://dianying.online/api/auth/oauth/qq/callback', 'state-app', {
        mobile: true,
        inWechat: false,
        inApp: true,
      })
    );
    expect(url.origin + url.pathname).toBe('https://graph.qq.com/oauth2.0/show');
    expect(url.searchParams.get('which')).toBe('Login');
    expect(url.searchParams.get('display')).toBe('mobile');
    expect(url.searchParams.get('client_id')).toBe('qq-app');
    expect(url.searchParams.get('redirect_uri')).toBe('https://dianying.online/api/auth/oauth/qq/callback');
    expect(url.searchParams.get('state')).toBe('state-app');
  });

  it('电脑上的 QQ 扫码登录走官方电脑扫码页，不走站内确认二维码', () => {
    process.env.QQ_APP_ID = 'qq-app';
    const url = new URL(
      oauthStartUrl('qq', 'https://dianying.online/api/auth/oauth/qq/callback', 'state-qr', {
        mobile: false,
        inWechat: false,
        inApp: false,
        qr: true,
      })
    );
    expect(url.origin + url.pathname).toBe('https://graph.qq.com/oauth2.0/show');
    expect(url.searchParams.get('which')).toBe('Login');
    expect(url.searchParams.get('display')).toBe('pc');
    expect(url.searchParams.get('client_id')).toBe('qq-app');
    expect(url.searchParams.get('redirect_uri')).toBe('https://dianying.online/api/auth/oauth/qq/callback');
    expect(url.searchParams.get('state')).toBe('state-qr');
  });

  it('手机上的 QQ 扫码登录走官方手机确认页，确认后才能回到网站', () => {
    process.env.QQ_APP_ID = 'qq-app';
    const url = new URL(
      oauthStartUrl('qq', 'https://dianying.online/api/auth/oauth/qq/callback', 'state-qr-mobile', {
        mobile: true,
        inWechat: false,
        inApp: false,
        qr: true,
      })
    );
    expect(url.origin + url.pathname).toBe('https://graph.qq.com/oauth2.0/authorize');
    expect(url.searchParams.get('display')).toBe('mobile');
    expect(url.searchParams.get('redirect_uri')).toBe('https://dianying.online/api/auth/oauth/qq/callback');
  });

  it('扫码登录的 state 能带回原来的凭证，确认后出示二维码的设备才能登录', () => {
    const state = signOAuthState('qq', 'ticket-from-qr');
    expect(oauthStateScanTicket(state)).toBe('ticket-from-qr');
    expect(oauthStateScanTicket(signOAuthState('qq'))).toBe('');
  });

  it('识别 LibreTV 客户端和 Android WebView，普通手机浏览器不算应用内', () => {
    expect(
      readOAuthClient(
        new Request('http://localhost/', {
          headers: {
            'user-agent':
              'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 LibreTV/1.0',
          },
        })
      )
    ).toEqual({ mobile: true, inWechat: false, inApp: true });
    expect(
      readOAuthClient(
        new Request('http://localhost/', {
          headers: {
            'user-agent':
              'Mozilla/5.0 (Linux; Android 13; SM-G9910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Mobile Safari/537.36',
          },
        })
      )
    ).toEqual({ mobile: true, inWechat: false, inApp: false });
    expect(
      readOAuthClient(
        new Request('http://localhost/', {
          headers: {
            'user-agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 LibreTV/0.1.2',
          },
        })
      )
    ).toEqual({ mobile: false, inWechat: false, inApp: false });
  });
});
