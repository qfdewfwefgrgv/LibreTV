import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildAuthorizeUrl,
  isOAuthProvider,
  oauthCapabilities,
  oauthProviderConfigured,
  parseQqMeResponse,
  parseQqTokenResponse,
  signOAuthState,
  verifyOAuthState,
} from './oauth';

const KEYS = ['QQ_APP_ID', 'QQ_APP_KEY', 'WECHAT_APP_ID', 'WECHAT_APP_SECRET', 'PROXY_SECRET', 'PASSWORD'];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  process.env.PROXY_SECRET = 'unit-test-oauth-secret';
  delete process.env.PASSWORD;
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('oauthProviderConfigured / oauthCapabilities', () => {
  it('凭据齐全才视为开通', () => {
    delete process.env.QQ_APP_ID;
    delete process.env.QQ_APP_KEY;
    delete process.env.WECHAT_APP_ID;
    delete process.env.WECHAT_APP_SECRET;
    expect(oauthProviderConfigured('qq')).toBe(false);
    expect(oauthProviderConfigured('wechat')).toBe(false);
    process.env.QQ_APP_ID = 'qid';
    expect(oauthProviderConfigured('qq')).toBe(false);
    process.env.QQ_APP_KEY = 'qkey';
    expect(oauthProviderConfigured('qq')).toBe(true);
    process.env.WECHAT_APP_ID = 'wid';
    process.env.WECHAT_APP_SECRET = 'wsec';
    expect(oauthCapabilities()).toEqual({ wechat: true, qq: true });
  });
});

describe('isOAuthProvider', () => {
  it('只接受 qq / wechat', () => {
    expect(isOAuthProvider('qq')).toBe(true);
    expect(isOAuthProvider('wechat')).toBe(true);
    expect(isOAuthProvider('github')).toBe(false);
    expect(isOAuthProvider(undefined)).toBe(false);
  });
});

describe('signOAuthState / verifyOAuthState', () => {
  it('正常签发与校验', () => {
    const token = signOAuthState('qq', 'qr');
    const parsed = verifyOAuthState(token, 'qq');
    expect(parsed).not.toBeNull();
    expect(parsed?.provider).toBe('qq');
    expect(parsed?.mode).toBe('qr');
  });

  it('provider 不匹配被拒绝', () => {
    const token = signOAuthState('qq', 'login');
    expect(verifyOAuthState(token, 'wechat')).toBeNull();
  });

  it('签名被篡改被拒绝', () => {
    const token = signOAuthState('qq', 'login');
    const forged = `${token.slice(0, token.lastIndexOf('.') + 1)}deadbeef`;
    expect(verifyOAuthState(forged, 'qq')).toBeNull();
  });

  it('过期 state 被拒绝', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const token = signOAuthState('qq', 'login');
      expect(verifyOAuthState(token, 'qq')).not.toBeNull();
      vi.setSystemTime(new Date('2026-01-01T00:11:00Z'));
      expect(verifyOAuthState(token, 'qq')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('QQ 响应解析', () => {
  it('token 查询串解析，错误 callback 抛错', () => {
    expect(parseQqTokenResponse('access_token=abc&expires_in=7776000')).toBe('abc');
    expect(() => parseQqTokenResponse('callback( {"error":100006,"error_description":"param wrong"} );')).toThrow(/param wrong/);
  });

  it('me 支持 callback 包裹与纯 JSON', () => {
    expect(parseQqMeResponse('callback( {"client_id":"1","openid":"oid"} );')).toEqual({ openid: 'oid', unionid: undefined });
    expect(parseQqMeResponse('{"openid":"oid2","unionid":"uid"}')).toEqual({ openid: 'oid2', unionid: 'uid' });
    expect(() => parseQqMeResponse('{"error":100030}')).toThrow();
  });
});

describe('buildAuthorizeUrl', () => {
  it('微信走 qrconnect 且带 snsapi_login', () => {
    process.env.WECHAT_APP_ID = 'wx-app';
    const url = buildAuthorizeUrl('wechat', 'login', 'https://example.com/api/auth/oauth/callback', 'st');
    expect(url).toContain('open.weixin.qq.com/connect/qrconnect');
    expect(url).toContain('scope=snsapi_login');
    expect(url).toContain('state=st');
  });

  it('QQ 走 oauth2.0/authorize', () => {
    process.env.QQ_APP_ID = 'qq-app';
    const url = buildAuthorizeUrl('qq', 'qr', 'https://example.com/api/auth/oauth/callback', 'st');
    expect(url).toContain('graph.qq.com/oauth2.0/authorize');
    expect(url).toContain('client_id=qq-app');
    expect(url).toContain('response_type=code');
  });
});
