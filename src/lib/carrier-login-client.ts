import type { SessionUser } from './types';
import { getSdkDiagnostics } from './carrier-diagnostics';

interface CarrierResult {
  code?: string | number;
  spToken?: string;
}

export interface CarrierPreview {
  maskedPhone: string;
  prefix: string;
  suffix: string;
  action: 'login' | 'bind';
}

interface RawCarrierPreview {
  maskedPhone: string;
  prefix?: string;
  suffix?: string;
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
  confirmPhone: (
    preview: CarrierPreview,
    verifyMiddle4: (middle4: string) => Promise<SessionUser>,
  ) => Promise<SessionUser | null>,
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
  let sdkStage: 'availability' | 'authorization' = 'availability';
  let sdkReport: ({
    sdkStage: 'availability' | 'authorization' | 'closed';
    sdkCode?: string;
  } & ReturnType<typeof getSdkDiagnostics>) | undefined;
  const sdkFailure = (result?: unknown) => {
    const rawCode = result && typeof result === 'object' && 'code' in result ? result.code : result;
    const value = typeof rawCode === 'string' || typeof rawCode === 'number' ? String(rawCode) : '';
    const sdkCode = /^600\d{3}$/.test(value) && value !== '600000' ? value : undefined;
    sdkReport = { sdkStage, sdkCode, ...getSdkDiagnostics(result) };
    const step = sdkStage === 'availability' ? '运营商鉴权' : '运营商授权';
    const message = sdkCode === '600015' ? `${step}超时` : `${step}失败`;
    return new Error(`${message}${sdkCode ? `（${sdkCode}）` : ''}，请用手机移动数据重试`);
  };
  try {
    // closeLoginPage 在官方 SDK 文档中提供，2.1.15 的类型声明遗漏了它。
    const server = new PhoneNumberServer() as InstanceType<typeof PhoneNumberServer> & { closeLoginPage(): void };
    let spToken: string | null;
    try {
      await waitForSdk<void>(signal, (resolve, reject) => {
        server.checkLoginAvailable({
          accessToken,
          jwtToken,
          success: (result) => {
            if (typeof result !== 'string' && String(result?.code) === '600000') resolve();
            else reject(sdkFailure(result));
          },
          error: (result) => reject(sdkFailure(result)),
        });
      });
      sdkStage = 'authorization';
      spToken = await waitForSdk<string | null>(signal, (resolve, reject) => {
        server.getLoginToken({
          timeout: 10,
          success: (result: CarrierResult) => {
            if (String(result?.code) === '600000' && result.spToken) resolve(result.spToken);
            else reject(sdkFailure(result));
          },
          error: (result: unknown) => reject(sdkFailure(result)),
          watch: (status) => {
            if (Number(status) === 2) resolve(null);
          },
          authPageOption: { navText: '本机号码授权', btnText: '同意授权并继续登录', isDialog: true, manualClose: true },
        });
      });
    } catch (error) {
      if (signal.aborted || sdkReport) throw error;
      throw sdkFailure();
    } finally {
      try { server.closeLoginPage(); } catch { /* 授权页可能已主动关闭 */ }
    }
    if (!spToken) {
      sdkReport = { sdkStage: 'closed' };
      return null;
    }
    const rawPreview = await requestCarrier<RawCarrierPreview>({ stage: 'complete', challenge, spToken }, { signal });
    if (!/^1[3-9]\d\*{4}\d{4}$/.test(rawPreview.maskedPhone) || !['login', 'bind'].includes(rawPreview.action)) {
      throw new Error('未取得用于确认的号码，请重新授权');
    }
    const preview: CarrierPreview = {
      maskedPhone: rawPreview.maskedPhone,
      prefix: rawPreview.prefix ?? rawPreview.maskedPhone.slice(0, 3),
      suffix: rawPreview.suffix ?? rawPreview.maskedPhone.slice(-4),
      action: rawPreview.action,
    };
    const verifyMiddle4 = async (middle4: string): Promise<SessionUser> => {
      signal.throwIfAborted();
      const { user } = await requestCarrier<{ user: SessionUser }>(
        { stage: 'confirm', challenge, middle4 },
        { signal },
      );
      confirmed = true;
      return user;
    };
    return await confirmPhone(preview, verifyMiddle4);
  } finally {
    if (!confirmed) void requestCarrier({ stage: 'cancel', challenge, ...sdkReport }, { keepalive: true }).catch(() => {});
  }
}
