import crypto from 'node:crypto';

/**
 * 第三方 OAuth 登录（QQ 互联 / 微信开放平台网站应用）。
 *
 * 只实现授权码模式，token / 用户信息全部在服务端交换，前端拿不到 appkey/secret：
 * - start：生成带 HMAC 签名的 state，写入 httpOnly cookie，302 到平台授权页；
 * - callback：校验 state（防 CSRF）→ code 换 token → 取 openid/unionid 与昵称 → 建号/找回 → 签发本站会话。
 *
 * 环境变量：
 * - QQ：QQ_APP_ID / QQ_APP_KEY
 * - 微信：WECHAT_APP_ID / WECHAT_APP_SECRET
 * - 可选 OAUTH_REDIRECT_BASE：回调地址的外网基址（反代场景显式指定，避免取到内部 Host）
 *
 * 回调地址固定为 `${base}/api/auth/oauth/callback`，需在开放平台登记为授权回调域。
 */

export type OAuthProvider = 'qq' | 'wechat';
export type OAuthMode = 'login' | 'qr';

export const OAUTH_STATE_COOKIE = 'ltv_oauth_state';
const STATE_TTL_MS = 10 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 8000;

interface OAuthStatePayload {
  provider: OAuthProvider;
  mode: OAuthMode;
  nonce: string;
  exp: number;
}

export interface OAuthProfile {
  provider: OAuthProvider;
  /** 稳定身份标识：优先 unionid，否则 openid */
  subject: string;
  openid: string;
  unionid?: string;
  nickname: string;
  avatar?: string;
}

export function isOAuthProvider(value: unknown): value is OAuthProvider {
  return value === 'qq' || value === 'wechat';
}

/** 平台凭据是否齐全（与 /api/status 的能力开关共用同一判断） */
export function oauthProviderConfigured(provider: OAuthProvider): boolean {
  if (provider === 'qq') {
    return Boolean(process.env.QQ_APP_ID && process.env.QQ_APP_KEY);
  }
  return Boolean(process.env.WECHAT_APP_ID && process.env.WECHAT_APP_SECRET);
}

export function oauthCapabilities(): { wechat: boolean; qq: boolean } {
  return {
    wechat: oauthProviderConfigured('wechat'),
    qq: oauthProviderConfigured('qq'),
  };
}

function oauthStateSecret(): string {
  const base = process.env.PROXY_SECRET || process.env.PASSWORD || '';
  return crypto.createHash('sha256').update(`${base}:libretv::oauth-state-salt`).digest('hex');
}

function hmac(payload: string): string {
  return crypto.createHmac('sha256', oauthStateSecret()).update(payload).digest('hex');
}

/** 生成一次性 state：<base64url(json)>.<hmac>，10 分钟内有效 */
export function signOAuthState(provider: OAuthProvider, mode: OAuthMode): string {
  const payload: OAuthStatePayload = {
    provider,
    mode,
    nonce: crypto.randomUUID(),
    exp: Date.now() + STATE_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${body}.${hmac(body)}`;
}

/** 校验 state 签名、时效与 provider，失败返回 null */
export function verifyOAuthState(token: string | undefined | null, provider: OAuthProvider): OAuthStatePayload | null {
  if (!token) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = hmac(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as OAuthStatePayload;
    if (parsed.provider !== provider) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    if (parsed.mode !== 'login' && parsed.mode !== 'qr') return null;
    return parsed;
  } catch {
    return null;
  }
}

/** 回调地址：优先显式基址，否则由代理头推导（与登录 cookie 的 secure 判定同源） */
export function oauthRedirectBase(req: Request): string {
  const explicit = (process.env.OAUTH_REDIRECT_BASE || '').trim().replace(/\/+$/, '');
  if (explicit) return explicit;
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.headers.get('host') || 'localhost:8080';
  const proto = (req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
    (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https'));
  return `${proto}://${host}`;
}

export function oauthCallbackUrl(req: Request): string {
  return `${oauthRedirectBase(req)}/api/auth/oauth/callback`;
}

/** 授权跳转地址（PC 站：微信走 qrconnect，QQ 走 oauth2.0/authorize） */
export function buildAuthorizeUrl(
  provider: OAuthProvider,
  mode: OAuthMode,
  redirectUri: string,
  state: string
): string {
  if (provider === 'wechat') {
    const appid = process.env.WECHAT_APP_ID || '';
    const params = new URLSearchParams({
      appid,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'snsapi_login',
      state,
    });
    return `https://open.weixin.qq.com/connect/qrconnect?${params.toString()}#wechat_redirect`;
  }
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: process.env.QQ_APP_ID || '',
    redirect_uri: redirectUri,
    state,
    scope: 'get_user_info',
    display: mode === 'qr' ? 'mobile' : 'pc',
  });
  return `https://graph.qq.com/oauth2.0/authorize?${params.toString()}`;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json, text/plain, */*' },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    cache: 'no-store',
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`上游返回 ${res.status}`);
  return text;
}

/** QQ token 返回的是 URL 查询串（access_token=...&expires_in=...），错误时是 callback({...}) */
export function parseQqTokenResponse(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('callback')) {
    const inner = trimmed.slice(trimmed.indexOf('{'), trimmed.lastIndexOf('}') + 1);
    const parsed = JSON.parse(inner) as { error?: number | string; error_description?: string };
    throw new Error(parsed.error_description || `QQ 授权失败（${parsed.error ?? '未知错误'}）`);
  }
  const params = new URLSearchParams(trimmed);
  const token = params.get('access_token');
  if (!token) throw new Error('QQ 未返回 access_token');
  return token;
}

/** QQ /me 可能返回 JSON 或 callback({...}) 包裹 */
export function parseQqMeResponse(text: string): { openid: string; unionid?: string } {
  const trimmed = text.trim();
  const jsonText = trimmed.startsWith('callback')
    ? trimmed.slice(trimmed.indexOf('{'), trimmed.lastIndexOf('}') + 1)
    : trimmed;
  const parsed = JSON.parse(jsonText) as { openid?: string; unionid?: string; error?: number | string; error_description?: string };
  if (parsed.error || !parsed.openid) throw new Error(parsed.error_description || 'QQ 未返回 openid');
  return { openid: parsed.openid, unionid: parsed.unionid };
}

function parseJsonObject(text: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(text.trim());
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('上游响应格式错误');
  return parsed as Record<string, unknown>;
}

/** 用 code 换取第三方身份；失败抛错，由路由统一转成带错误码的跳转 */
export async function exchangeOAuthCode(
  provider: OAuthProvider,
  code: string,
  redirectUri: string
): Promise<OAuthProfile> {
  if (provider === 'qq') {
    const appId = process.env.QQ_APP_ID || '';
    const appKey = process.env.QQ_APP_KEY || '';
    const tokenParams = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: appId,
      client_secret: appKey,
      code,
      redirect_uri: redirectUri,
    });
    const accessToken = parseQqTokenResponse(await fetchText(`https://graph.qq.com/oauth2.0/token?${tokenParams.toString()}`));
    const meParams = new URLSearchParams({ access_token: accessToken, fmt: 'json', unionid: '1' });
    const { openid, unionid } = parseQqMeResponse(await fetchText(`https://graph.qq.com/oauth2.0/me?${meParams.toString()}`));
    const infoParams = new URLSearchParams({
      access_token: accessToken,
      oauth_consumer_key: appId,
      openid,
    });
    const info = parseJsonObject(await fetchText(`https://graph.qq.com/user/get_user_info?${infoParams.toString()}`));
    if (typeof info.ret === 'number' && info.ret < 0) {
      throw new Error(typeof info.msg === 'string' ? info.msg : 'QQ 用户信息获取失败');
    }
    return {
      provider,
      subject: unionid || openid,
      openid,
      unionid,
      nickname: typeof info.nickname === 'string' && info.nickname ? info.nickname : 'QQ 用户',
      avatar: typeof info.figureurl_qq_2 === 'string' ? info.figureurl_qq_2 : undefined,
    };
  }

  const appId = process.env.WECHAT_APP_ID || '';
  const secret = process.env.WECHAT_APP_SECRET || '';
  const tokenParams = new URLSearchParams({
    appid: appId,
    secret,
    code,
    grant_type: 'authorization_code',
  });
  const token = parseJsonObject(await fetchText(`https://api.weixin.qq.com/sns/oauth2/access_token?${tokenParams.toString()}`));
  if (typeof token.errcode === 'number') {
    throw new Error(typeof token.errmsg === 'string' ? token.errmsg : '微信授权失败');
  }
  const accessToken = typeof token.access_token === 'string' ? token.access_token : '';
  const openid = typeof token.openid === 'string' ? token.openid : '';
  if (!accessToken || !openid) throw new Error('微信未返回有效的授权信息');
  const unionid = typeof token.unionid === 'string' ? token.unionid : undefined;
  let nickname = '微信用户';
  let avatar: string | undefined;
  try {
    const infoParams = new URLSearchParams({ access_token: accessToken, openid, lang: 'zh_CN' });
    const info = parseJsonObject(await fetchText(`https://api.weixin.qq.com/sns/userinfo?${infoParams.toString()}`));
    if (typeof info.nickname === 'string' && info.nickname) nickname = info.nickname;
    if (typeof info.headimgurl === 'string') avatar = info.headimgurl;
  } catch {
    // 昵称/头像属于附加信息，失败不影响以 openid 完成登录
  }
  return { provider, subject: unionid || openid, openid, unionid, nickname, avatar };
}
