import type { SessionUser } from './types';
import { getSdkDiagnostics } from './carrier-diagnostics';

interface CarrierResult {
  code?: string | number;
  spToken?: string;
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
  signal: AbortSignal,
  onSdkDialogChange?: (open: boolean) => void,
): Promise<SessionUser | null> {
  // SDK 依赖 window，只在浏览器发起授权时加载。
  const { PhoneNumberServer } = await import('aliyun_numberauthsdk_web').catch(() => {
    throw new Error('号码认证组件不可用，请联系管理员');
  });
  if (typeof PhoneNumberServer !== 'function') throw new Error('号码认证组件不可用，请联系管理员');
  const { accessToken, jwtToken, challenge } = await requestCarrier<{
    accessToken: string; jwtToken: string; challenge: string;
  }>({ stage: 'prepare' }, { signal });
  let completed = false;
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
      onSdkDialogChange?.(true);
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
          authPageOption: { navText: '本机授权登录', btnText: '同意授权并登录', isDialog: true, manualClose: true },
        });
      });
    } catch (error) {
      if (signal.aborted || sdkReport) throw error;
      throw sdkFailure();
    } finally {
      onSdkDialogChange?.(false);
      try { server.closeLoginPage(); } catch { /* 授权页可能已主动关闭 */ }
    }
    if (!spToken) {
      sdkReport = { sdkStage: 'closed' };
      return null;
    }
    const { user } = await requestCarrier<{ user: SessionUser }>(
      { stage: 'complete', challenge, spToken },
      { signal },
    );
    completed = true;
    return user;
  } finally {
    if (!completed) void requestCarrier({ stage: 'cancel', challenge, ...sdkReport }, { keepalive: true }).catch(() => {});
  }
}
