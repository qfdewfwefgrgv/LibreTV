import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

/** 配置阿里云四项后，发送验证码必须走真实签名请求，而不是写日志。 */
function send(target: string) {
  return POST(
    new Request('http://localhost/api/auth/code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'sms', target }),
    })
  );
}

interface Call {
  url: string;
  init: RequestInit;
}

describe('POST /api/auth/code 使用阿里云短信', () => {
  let calls: Call[] = [];

  beforeEach(() => {
    calls = [];
    vi.stubEnv('ALIYUN_DYPNS_ACCESS_KEY_ID', '');
    vi.stubEnv('ALIYUN_DYPNS_ACCESS_KEY_SECRET', '');
    vi.stubEnv('ALIYUN_DYPNS_SIGN_NAME', '');
    vi.stubEnv('ALIYUN_DYPNS_TEMPLATE_CODE', '');
    vi.stubEnv('ALIYUN_SMS_ACCESS_KEY_ID', 'test-ak');
    vi.stubEnv('ALIYUN_SMS_ACCESS_KEY_SECRET', 'test-sk');
    vi.stubEnv('ALIYUN_SMS_SIGN_NAME', '测试签名');
    vi.stubEnv('ALIYUN_SMS_TEMPLATE_CODE', 'SMS_123456');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function mockAliyun(body: unknown) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );
  }

  it('生成 V3 签名请求并把验证码放进模板参数', async () => {
    mockAliyun({ Code: 'OK', Message: 'OK', BizId: 'biz-1', RequestId: 'req-1' });
    const res = await send('13800138001');
    const data = (await res.json()) as { success?: boolean; devMode?: boolean };
    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.devMode).toBeUndefined();
    expect(calls).toHaveLength(1);

    const { url, init } = calls[0];
    expect(url).toContain('https://dysmsapi.aliyuncs.com/?PhoneNumbers=13800138001');
    expect(url).toContain('TemplateCode=SMS_123456');
    expect(url).toContain('TemplateParam=%7B%22code%22%3A%22');
    const param = JSON.parse(decodeURIComponent(url.slice(url.indexOf('TemplateParam=') + 'TemplateParam='.length))) as {
      code: string;
    };
    expect(param.code).toMatch(/^\d{6}$/);

    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-acs-action']).toBe('SendSms');
    expect(headers['x-acs-version']).toBe('2017-05-25');
    expect(headers['x-acs-content-sha256']).toHaveLength(64);
    expect(headers.Authorization).toMatch(/^ACS3-HMAC-SHA256 Credential=test-ak,SignedHeaders=.*,Signature=[0-9a-f]{64}$/);
    // host 由 HTTP 客户端自动设置，避免 Node fetch 禁止手动设置 host
    expect(headers.host).toBeUndefined();
  });

  it('真实 HTTP 请求能带上签名头并解析 OK 响应', async () => {
    let captured: { url?: string; headers: http.IncomingHttpHeaders } | null = null;
    const server = http.createServer((req, res) => {
      captured = { url: req.url, headers: req.headers };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ Code: 'OK', Message: 'OK', BizId: 'biz-3', RequestId: 'req-3' }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    vi.stubEnv('ALIYUN_SMS_ENDPOINT', `http://127.0.0.1:${port}`);
    try {
      const res = await send('13800138003');
      expect(res.status).toBe(200);
      expect(captured).not.toBeNull();
      expect(captured!.headers.authorization).toMatch(/^ACS3-HMAC-SHA256 /);
      expect(captured!.headers.host).toBe(`127.0.0.1:${port}`);
      expect(captured!.headers['x-acs-action']).toBe('SendSms');
      expect(captured!.url).toContain('PhoneNumbers=13800138003');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('阿里云返回错误码时透出原因并撤销冷却', async () => {
    mockAliyun({ Code: 'isv.BUSINESS_LIMIT_CONTROL', Message: '触发分钟级流控', RequestId: 'req-err' });
    const res = await send('13800138002');
    const data = (await res.json()) as { success?: boolean; error?: string };
    expect(res.status).toBe(502);
    expect(data.success).toBe(false);
    expect(data.error).toContain('isv.BUSINESS_LIMIT_CONTROL');
    expect(data.error).toContain('触发分钟级流控');

    mockAliyun({ Code: 'OK', Message: 'OK', BizId: 'biz-2', RequestId: 'req-2' });
    const retry = await send('13800138002');
    expect(retry.status).toBe(200);
    expect(calls).toHaveLength(2);
  });
});
