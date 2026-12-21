import type { SessionUser } from './types';

interface CarrierResult {
  code?: string | number;
  spToken?: string;
}

interface NumberServer {
  checkLoginAvailable(options: {
    accessToken: string;
    jwtToken: string;
    success: (result: CarrierResult) => void;
    error: () => void;
  }): void;
  getLoginToken(options: {
    success: (result: CarrierResult) => void;
    error: () => void;
    watch: (status: number) => void;
    authPageOption: { navText: string; btnText: string; isDialog: boolean; manualClose: boolean };
  }): void;
  closeLoginPage(): void;
}

type NumberServerConstructor = new () => NumberServer;
type CarrierWindow = Window & { PhoneNumberServer?: NumberServerConstructor };
let sdk: Promise<NumberServerConstructor> | undefined;

function loadSdk(): Promise<NumberServerConstructor> {
  const page = window as CarrierWindow;
  if (page.PhoneNumberServer) return Promise.resolve(page.PhoneNumberServer);
  if (!sdk) {
    sdk = new Promise<NumberServerConstructor>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/vendor/numberAuth-web-sdk.js';
      const fail = () => {
        script.remove();
        reject(new Error('号码认证组件不可用，请联系管理员'));
      };
      script.onload = () => {
        if (page.PhoneNumberServer) resolve(page.PhoneNumberServer);
        else fail();
      };
      script.onerror = fail;
      document.head.appendChild(script);
    }).catch((error) => {
      sdk = undefined;
      throw error;
    });
  }
  return sdk;
}

async function requestCarrier<T>(body: object): Promise<T> {
  const response = await fetch('/api/auth/carrier', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) throw new Error(result?.error || '本机号码授权失败');
  return result as T;
}

/** 完成运营商授权，服务端只接收运营商凭证。 */
export async function loginByCarrier(): Promise<SessionUser> {
  const NumberServer = await loadSdk();
  const { accessToken, jwtToken, challenge } = await requestCarrier<{
    accessToken: string; jwtToken: string; challenge: string;
  }>({ stage: 'prepare' });
  const server = new NumberServer();
  await new Promise<void>((resolve, reject) => {
    const unavailable = () => reject(new Error('本机号码授权不可用，请开启手机移动数据后重试'));
    server.checkLoginAvailable({
      accessToken,
      jwtToken,
      success: (result) => String(result.code) === '600000' ? resolve() : unavailable(),
      error: unavailable,
    });
  });
  try {
    const spToken = await new Promise<string>((resolve, reject) => {
      server.getLoginToken({
        success: (result) => {
          if (String(result.code) === '600000' && result.spToken) resolve(result.spToken);
          else reject(new Error('运营商未能确认本机号码'));
        },
        error: () => reject(new Error('本机号码授权失败，请重试')),
        watch: (status) => {
          if (Number(status) === 2) reject(new Error('已取消本机号码授权'));
        },
        authPageOption: { navText: '本机号码登录', btnText: '授权并登录', isDialog: true, manualClose: true },
      });
    });
    const { user } = await requestCarrier<{ user: SessionUser }>({ stage: 'complete', challenge, spToken });
    return user;
  } finally {
    try { server.closeLoginPage(); } catch { /* 授权页可能已主动关闭 */ }
  }
}
