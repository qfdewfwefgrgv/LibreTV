import type { SessionUser } from './types';

interface CarrierResult {
  code?: string | number;
  spToken?: string;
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
  // SDK 依赖 window，只在浏览器发起授权时加载。
  const { PhoneNumberServer } = await import('aliyun_numberauthsdk_web').catch(() => {
    throw new Error('号码认证组件不可用，请联系管理员');
  });
  if (typeof PhoneNumberServer !== 'function') throw new Error('号码认证组件不可用，请联系管理员');
  const { accessToken, jwtToken, challenge } = await requestCarrier<{
    accessToken: string; jwtToken: string; challenge: string;
  }>({ stage: 'prepare' });
  // closeLoginPage 在官方 SDK 文档中提供，2.1.15 的类型声明遗漏了它。
  const server = new PhoneNumberServer() as InstanceType<typeof PhoneNumberServer> & { closeLoginPage(): void };
  await new Promise<void>((resolve, reject) => {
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
  try {
    const spToken = await new Promise<string>((resolve, reject) => {
      server.getLoginToken({
        success: (result: CarrierResult) => {
          if (String(result?.code) === '600000' && result.spToken) resolve(result.spToken);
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
