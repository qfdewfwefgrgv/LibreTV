import crypto from 'node:crypto';
import { getSessionSecret } from './auth';

export type OAuthProvider = 'wechat' | 'qq';

const STATE_TTL_MS = 10 * 60 * 1000;

export function oauthConfigured(provider: OAuthProvider): boolean {
  if (provider === 'wechat') return Boolean(process.env.WECHAT_APP_ID && process.env.WECHAT_APP_SECRET);
  return Boolean(process.env.QQ_APP_ID && process.env.QQ_APP_KEY);
}

export const OAUTH_COOKIE = 'ltv_oauth';
const usedOAuthNonces = new Set<string>();

export function signOAuthState(provider: OAuthProvider, scanTicket?: string): string {
  const ticket = String(scanTicket || '').trim();
  const body = Buffer.from(
    JSON.stringify({
      provider,
      exp: Date.now() + STATE_TTL_MS,
      nonce: crypto.randomBytes(8).toString('hex'),
      ...(ticket ? { scanTicket: ticket } : {}),
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function parseOAuthState(state: string | undefined, provider: OAuthProvider): { nonce: string; scanTicket: string } | null {
  const [body, sig] = String(state || '').split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      provider?: string;
      exp?: number;
      nonce?: string;
      scanTicket?: string;
    };
    if (parsed.provider !== provider || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    if (!parsed.nonce) return null;
    return { nonce: parsed.nonce, scanTicket: typeof parsed.scanTicket === 'string' ? parsed.scanTicket : '' };
  } catch {
    return null;
  }
}

export function oauthStateNonce(state: string | undefined): string | null {
  const [body] = String(state || '').split('.');
  if (!body) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { nonce?: string };
    return parsed.nonce || null;
  } catch {
    return null;
  }
}

export function readOAuthState(state: string | undefined, provider: OAuthProvider, cookieNonce?: string | null): boolean {
  const parsed = parseOAuthState(state, provider);
  if (!parsed) return false;
  if (!cookieNonce || cookieNonce !== parsed.nonce) return false;
  if (usedOAuthNonces.has(parsed.nonce)) return false;
  usedOAuthNonces.add(parsed.nonce);
  return true;
}

export function oauthStateScanTicket(state: string | undefined): string {
  const [body, sig] = String(state || '').split('.');
  if (!body || !sig) return '';
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return '';
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { scanTicket?: string };
    return typeof parsed.scanTicket === 'string' ? parsed.scanTicket : '';
  } catch {
    return '';
  }
}

export interface OAuthClient {
  /** 手机浏览器 */
  mobile: boolean;
  /** 微信内置浏览器，才能拉起当前微信账号确认 */
  inWechat: boolean;
  /** Android 应用或 WebView，处理不了 QQ 的 wtloginmqq 跳转 */
  inApp?: boolean;
  /** QQ 扫码登录：强制官方电脑扫码页，让手机 QQ 扫官方二维码 */
  qr?: boolean;
}

export function readOAuthClient(req: Request): OAuthClient {
  const ua = req.headers.get('user-agent') || '';
  return {
    mobile: /Android|iPhone|iPad|Mobile/i.test(ua),
    inWechat: /MicroMessenger/i.test(ua),
    inApp: /Android/i.test(ua) && (/LibreTV/i.test(ua) || /;\s*wv\)/i.test(ua)),
  };
}

/**
 * 官方授权地址。
 * 微信：在微信里打开时走网页授权，用当前登录的微信确认；电脑上走开放平台扫码。
 * QQ：手机浏览器带 display=mobile，由 QQ 拉起已登录的账号确认。
 *     应用内 WebView 改走 /oauth2.0/show 的手机网页登录，避免跳 wtloginmqq 后提示网页无法打开。
 *     电脑扫码走官方电脑扫码页。手机上再出示电脑二维码时，确认后页面不会跳回本站，
 *     所以手机扫码改走官方手机确认页，确认完成后回到网站。
 */
export function oauthStartUrl(
  provider: OAuthProvider,
  redirectUri: string,
  state: string,
  client: OAuthClient = { mobile: false, inWechat: false, inApp: false }
): string {
  if (provider === 'wechat' && client.inWechat) {
    const url = new URL('https://open.weixin.qq.com/connect/oauth2/authorize');
    url.searchParams.set('appid', process.env.WECHAT_APP_ID || '');
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'snsapi_userinfo');
    url.searchParams.set('state', state);
    return `${url.toString()}#wechat_redirect`;
  }
  if (provider === 'wechat') {
    const url = new URL('https://open.weixin.qq.com/connect/qrconnect');
    url.searchParams.set('appid', process.env.WECHAT_APP_ID || '');
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'snsapi_login');
    url.searchParams.set('state', state);
    return `${url.toString()}#wechat_redirect`;
  }
  const desktopQr = Boolean(client.qr && !client.mobile && !client.inApp);
  const inAppPassword = Boolean(client.inApp && !client.qr);
  const url = new URL(
    desktopQr || inAppPassword ? 'https://graph.qq.com/oauth2.0/show' : 'https://graph.qq.com/oauth2.0/authorize'
  );
  if (desktopQr || inAppPassword) url.searchParams.set('which', 'Login');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', process.env.QQ_APP_ID || '');
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('state', state);
  url.searchParams.set('scope', 'get_user_info');
  if (desktopQr) url.searchParams.set('display', 'pc');
  else if (inAppPassword || client.mobile) url.searchParams.set('display', 'mobile');
  return url.toString();
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const data: unknown = await res.json();
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
}

/**
 * 从 QQ 开放平台的错误响应里提取可读原因（如 redirect_uri 校验失败、code 已失效）：
 * token 接口出错返回 JSON（{"error":100010,"error_description":"..."}），me 接口包在 callback( ... ); 里。
 * 取不到就返回空串——不把整段响应原文直接暴露给用户。
 */
function qqErrorDetail(text: string): string {
  const matched = text.match(/\{[\s\S]*\}/);
  if (!matched) return '';
  try {
    const j = JSON.parse(matched[0]) as { error_description?: string; error?: number | string };
    if (j.error_description) return `（${j.error_description}）`;
    if (j.error !== undefined) return `（错误码 ${j.error}）`;
  } catch {
    /* 非 JSON */
  }
  return '';
}

/** 用授权码换 openid 和昵称。失败抛出中文原因，不返回令牌。 */
export async function exchangeOAuthCode(
  provider: OAuthProvider,
  code: string,
  redirectUri: string
): Promise<{ openid: string; name: string }> {
  if (provider === 'wechat') {
    const tokenUrl = new URL('https://api.weixin.qq.com/sns/oauth2/access_token');
    tokenUrl.searchParams.set('appid', process.env.WECHAT_APP_ID || '');
    tokenUrl.searchParams.set('secret', process.env.WECHAT_APP_SECRET || '');
    tokenUrl.searchParams.set('code', code);
    tokenUrl.searchParams.set('grant_type', 'authorization_code');
    const token = await readJson(await fetch(tokenUrl, { signal: AbortSignal.timeout(8000) }));
    if (typeof token.openid !== 'string' || typeof token.access_token !== 'string') {
      throw new Error('微信没有返回登录身份');
    }
    let name = '微信用户';
    try {
      const infoUrl = new URL('https://api.weixin.qq.com/sns/userinfo');
      infoUrl.searchParams.set('access_token', token.access_token);
      infoUrl.searchParams.set('openid', token.openid);
      infoUrl.searchParams.set('lang', 'zh_CN');
      const info = await readJson(await fetch(infoUrl, { signal: AbortSignal.timeout(8000) }));
      if (typeof info.nickname === 'string' && info.nickname.trim()) name = info.nickname.trim();
    } catch {
      // 昵称拿不到也能登录
    }
    return { openid: token.openid, name };
  }

  const tokenUrl = new URL('https://graph.qq.com/oauth2.0/token');
  tokenUrl.searchParams.set('grant_type', 'authorization_code');
  tokenUrl.searchParams.set('client_id', process.env.QQ_APP_ID || '');
  tokenUrl.searchParams.set('client_secret', process.env.QQ_APP_KEY || '');
  tokenUrl.searchParams.set('code', code);
  tokenUrl.searchParams.set('redirect_uri', redirectUri);
  tokenUrl.searchParams.set('fmt', 'json');
  const tokenText = await (await fetch(tokenUrl, { signal: AbortSignal.timeout(8000) })).text();
  let accessToken = new URLSearchParams(tokenText).get('access_token');
  if (!accessToken) {
    const tokenJson = tokenText.match(/\{[\s\S]*\}/);
    if (tokenJson) {
      try {
        const parsed = JSON.parse(tokenJson[0]) as { access_token?: unknown };
        if (typeof parsed.access_token === 'string' && parsed.access_token) accessToken = parsed.access_token;
      } catch {
        /* 非 JSON */
      }
    }
  }
  if (!accessToken) throw new Error(`QQ 没有返回登录身份${qqErrorDetail(tokenText)}`);
  const meUrl = new URL('https://graph.qq.com/oauth2.0/me');
  meUrl.searchParams.set('access_token', accessToken);
  meUrl.searchParams.set('fmt', 'json');
  const meText = await (
    await fetch(meUrl, {
      signal: AbortSignal.timeout(8000),
    })
  ).text();
  const matched = meText.match(/\{[\s\S]*\}/);
  const me = matched ? (JSON.parse(matched[0]) as { openid?: string; error?: number | string; error_description?: string }) : {};
  if (!me.openid) {
    const detail = me.error_description ? `（${me.error_description}）` : qqErrorDetail(meText);
    throw new Error(`QQ 没有返回登录身份${detail}`);
  }
  let name = 'QQ用户';
  try {
    const infoUrl = new URL('https://graph.qq.com/user/get_user_info');
    infoUrl.searchParams.set('access_token', accessToken);
    infoUrl.searchParams.set('oauth_consumer_key', process.env.QQ_APP_ID || '');
    infoUrl.searchParams.set('openid', me.openid);
    const info = await readJson(await fetch(infoUrl, { signal: AbortSignal.timeout(8000) }));
    if (typeof info.nickname === 'string' && info.nickname.trim()) name = info.nickname.trim();
  } catch {
    // 昵称拿不到也能登录
  }
  return { openid: me.openid, name };
}
