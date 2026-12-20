import crypto from 'node:crypto';
import { hmacSign } from './auth';

/**
 * QQ 互联 OAuth2（connect.qq.com）服务端流程：
 * - 授权：/api/auth/qq → 302 到 graph.qq.com/oauth2.0/authorize（携带防 CSRF 的 state）；
 * - 回调：/api/auth/qq/callback → code 换 access_token → openid → 用户资料 → 自动建号/登录；
 * - 凭据：环境变量 QQ_APP_ID / QQ_APP_KEY（QQ 互联平台申请，回调域名需与申请时填写的一致）。
 */

const AUTHORIZE_URL = 'https://graph.qq.com/oauth2.0/authorize';
const TOKEN_URL = 'https://graph.qq.com/oauth2.0/token';
const ME_URL = 'https://graph.qq.com/oauth2.0/me';
const USER_INFO_URL = 'https://graph.qq.com/user/get_user_info';

/** QQ 登录状态 cookie（state 校验，10 分钟内一次性有效） */
export const QQ_STATE_COOKIE = 'ltv_oauth_state';
const STATE_TTL_MS = 10 * 60 * 1000;

export interface QQConfig {
  appId: string;
  appKey: string;
}

export function getQQConfig(): QQConfig | null {
  const appId = process.env.QQ_APP_ID;
  const appKey = process.env.QQ_APP_KEY;
  if (!appId || !appKey) return null;
  return { appId, appKey };
}

/** 从反代头取站点对外地址（x-forwarded-proto / host），供回调 redirect_uri 使用 */
export function siteOriginFromRequest(req: Request): string {
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'http';
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host') || 'localhost';
  return `${proto}://${host}`;
}

/** 生成防 CSRF 的 state：`<nonce>.<expiresAt>.<hmac>`，同时写入短命 cookie，回调时双向比对 */
export function createOAuthState(): { state: string; expiresAt: number } {
  const nonce = crypto.randomBytes(16).toString('hex');
  const expiresAt = Date.now() + STATE_TTL_MS;
  const state = `${nonce}.${expiresAt}.${hmacSign(`${nonce}.${expiresAt}`)}`;
  return { state, expiresAt };
}

/** 校验回调携带的 state：签名有效且未过期 */
export function verifyOAuthState(state: string | null | undefined): boolean {
  if (!state) return false;
  const parts = state.split('.');
  if (parts.length !== 3) return false;
  const [nonce, expiresAtRaw, sig] = parts;
  const expiresAt = parseInt(expiresAtRaw, 10);
  if (!Number.isFinite(expiresAt) || Date.now() >= expiresAt) return false;
  let expected: string;
  try {
    expected = hmacSign(`${nonce}.${expiresAt}`);
  } catch {
    return false;
  }
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** 授权页地址 */
export function buildAuthorizeUrl(config: QQConfig, redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.appId,
    redirect_uri: redirectUri,
    state,
    scope: 'get_user_info',
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
}

/** code 换 access_token（fmt=json 强制返回 JSON；QQ 部分接口默认返回 JS 回调形式） */
async function exchangeToken(config: QQConfig, code: string, redirectUri: string): Promise<string> {
  const params = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: config.appId,
    client_secret: config.appKey,
    code,
    redirect_uri: redirectUri,
    fmt: 'json',
  });
  const res = await fetch(`${TOKEN_URL}?${params.toString()}`, { cache: 'no-store' });
  const text = await res.text();
  let data: TokenResponse;
  try {
    data = JSON.parse(text) as TokenResponse;
  } catch {
    const json = text.match(/\{[\s\S]*\}/)?.[0];
    if (json) {
      data = JSON.parse(json) as TokenResponse;
    } else {
      const q = new URLSearchParams(text);
      data = { access_token: q.get('access_token') ?? undefined };
    }
  }
  if (!data.access_token) {
    throw new Error(data.error_description || data.error || 'QQ 授权失败：未获取到 access_token');
  }
  return data.access_token;
}

interface MeResponse {
  client_id?: string;
  openid?: string;
  error?: number;
  error_description?: string;
}

/** 获取用户 openid */
async function fetchOpenId(accessToken: string): Promise<string> {
  const params = new URLSearchParams({ access_token: accessToken, fmt: 'json' });
  const res = await fetch(`${ME_URL}?${params.toString()}`, { cache: 'no-store' });
  const text = await res.text();
  let data: MeResponse;
  try {
    data = JSON.parse(text) as MeResponse;
  } catch {
    const json = text.match(/\{[\s\S]*\}/)?.[0];
    data = json ? (JSON.parse(json) as MeResponse) : {};
  }
  if (!data.openid) {
    throw new Error(data.error_description || 'QQ 授权失败：未获取到 openid');
  }
  return data.openid;
}

export interface QQUserInfo {
  openid: string;
  nickname?: string;
}

/** 获取昵称（失败不阻塞登录，只影响自动建号时的用户名候选） */
async function fetchNickname(config: QQConfig, accessToken: string, openid: string): Promise<string | undefined> {
  try {
    const params = new URLSearchParams({
      access_token: accessToken,
      oauth_consumer_key: config.appId,
      openid,
    });
    const res = await fetch(`${USER_INFO_URL}?${params.toString()}`, { cache: 'no-store' });
    const data = (await res.json()) as { ret?: number; nickname?: string };
    if (data.ret === 0 && data.nickname) return data.nickname;
    return undefined;
  } catch {
    return undefined;
  }
}

/** 完整换取流程：code → openid + 昵称 */
export async function exchangeQQUser(config: QQConfig, code: string, redirectUri: string): Promise<QQUserInfo> {
  const accessToken = await exchangeToken(config, code, redirectUri);
  const openid = await fetchOpenId(accessToken);
  const nickname = await fetchNickname(config, accessToken, openid);
  return { openid, nickname };
}
