import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyOtp } from '@/lib/otp';
import { POST } from './route';

/** 配好阿里云号码认证短信认证后，验证码必须走真实签名请求，并用平台返回码覆盖本地占位码。 */
function send(target: string) {
  return POST(
    new Request('http://localhost/api/auth/code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'sms', target }),
    })
  );
}

describe('POST /api/auth/code 使用阿里云号码认证短信认证', () => {
  let urls: string[] = [];

  beforeEach(() => {
    urls = [];
    vi.stubEnv('ALIYUN_DYPNS_ACCESS_KEY_ID', 'test-ak');
    vi.stubEnv('ALIYUN_DYPNS_ACCESS_KEY_SECRET', 'test-sk');
    vi.stubEnv('ALIYUN_DYPNS_SIGN_NAME', '恒创联众');
    vi.stubEnv('ALIYUN_DYPNS_TEMPLATE_CODE', '100001');
    vi.stubEnv('ALIYUN_SMS_ACCESS_KEY_ID', '');
    vi.stubEnv('TENCENT_SMS_SECRET_ID', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('调用 SendSmsVerifyCode 并让用户收到的平台验证码通过本地校验', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return new Response(JSON.stringify({ Code: 'OK', Model: { VerifyCode: '246810' } }), { status: 200 });
      })
    );

    const res = await send('13800138009');
    const data = (await res.json()) as { success?: boolean; devMode?: boolean };
    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.devMode).toBeUndefined();
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('dypnsapi.aliyuncs.com');
    expect(urls[0]).toContain('Action=SendSmsVerifyCode');

    // 本地存的码已经被替换为阿里云返回的 246810，而不是本地随机占位码
    expect(verifyOtp('sms', '13800138009', '246810').ok).toBe(true);
  });

  it('阿里云返回错误码时透出原因并撤销冷却', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ Code: 'FREQUENCY_FAIL', Message: '频控', RequestId: 'r-1' }), { status: 200 }))
    );
    const res = await send('13800138010');
    const data = (await res.json()) as { success?: boolean; error?: string };
    expect(res.status).toBe(502);
    expect(data.success).toBe(false);
    expect(data.error).toContain('FREQUENCY_FAIL');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ Code: 'OK', Model: { VerifyCode: '112233' } }), { status: 200 }))
    );
    const retry = await send('13800138010');
    expect(retry.status).toBe(200);
  });
});