import type { SessionUser } from './types';

interface CarrierResult {
  code?: string | number;
  spToken?: string;
}

export interface CarrierPreview {
  maskedPhone: string;
  action: 'login' | 'bind';
}

async function requestCarrier<T>(body: object, options?: Pick<RequestInit, 'signal' | 'keepalive'>): Promise<T> {
  const response = await fetch('/api/auth/carrier', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
    body: JSON.stringify(body),
    ...options,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) throw new Error(result?.error || '本机号码授权失败');
  return result as T;
}

function waitForSdk<T>(
  signal: AbortSignal,
  start: (resolve: (value: T) => void, reject: (reason: Error) => void) => void,
): Promise<T> {
  const abort = () => rejectOnAbort?.(signal.reason);
  let rejectOnAbort: ((reason: unknown) => void) | undefined;
  return new Promise<T>((resolve, reject) => {
    signal.throwIfAborted();
    rejectOnAbort = reject;
    signal.addEventListener('abort', abort, { once: true });
    start(resolve, reject);
  }).finally(() => signal.removeEventListener('abort', abort));
}

export async function loginByCarrier(
  confirmPhone: (preview: CarrierPreview) => Promise<boolean>,
  signal: AbortSignal,
): Promise<SessionUser | null> {
  // SDK 依赖 window，只在浏览器发起授权时加载。
  const { PhoneNumberServer } = await import('aliyun_numberauthsdk_web').catch(() => {
    throw new Error('号码认证组件不可用，请联系管理员');
  });
  if (typeof PhoneNumberServer !== 'function') throw new Error('号码认证组件不可用，请联系管理员');
  const { accessToken, jwtToken, challenge } = await requestCarrier<{
    accessToken: string; jwtToken: string; challenge: string;
  }>({ stage: 'prepare' }, { signal });
  let confirmed = false;
  try {
    // closeLoginPage 在官方 SDK 文档中提供，2.1.15 的类型声明遗漏了它。
    const server = new PhoneNumberServer() as InstanceType<typeof PhoneNumberServer> & { closeLoginPage(): void };
    let spToken: string | null;
    try {
      await waitForSdk<void>(signal, (resolve, reject) => {
        const unavailable = () => reject(new Error('本机号码授权不可用，请开启手机移动数据后重试'));
        server.checkLoginAvailable({
          accessToken,
          jwtToken,
          success: (result) => {
            if (typeof result !== 'string' && String(result?.code) === '600000') resolve();
            else unavailable();
          },
          error: unavailable,
        });
      });
      spToken = await waitForSdk<string | null>(signal, (resolve, reject) => {
        server.getLoginToken({
          success: (result: CarrierResult) => {
            if (String(result?.code) === '600000' && result.spToken) resolve(result.spToken);
            else reject(new Error('运营商未能确认本机号码'));
          },
          error: () => reject(new Error('本机号码授权失败，请重试')),
          watch: (status) => {
            if (Number(status) === 2) resolve(null);
          },
          authPageOption: { navText: '本机号码授权', btnText: '同意并授权', isDialog: true, manualClose: true },
        });
      });
    } finally {
      try { server.closeLoginPage(); } catch { /* 授权页可能已主动关闭 */ }
    }
    if (!spToken) return null;
    const preview = await requestCarrier<CarrierPreview>({ stage: 'complete', challenge, spToken }, { signal });
    if (!/^1[3-9]\d\*{4}\d{4}$/.test(preview.maskedPhone) || !['login', 'bind'].includes(preview.action)) {
      throw new Error('未取得用于确认的号码，请重新授权');
    }
    if (!await confirmPhone(preview)) return null;
    signal.throwIfAborted();
    const { user } = await requestCarrier<{ user: SessionUser }>({ stage: 'confirm', challenge }, { signal });
    confirmed = true;
    return user;
  } finally {
    if (!confirmed) void requestCarrier({ stage: 'cancel', challenge }, { keepalive: true }).catch(() => {});
  }
}
