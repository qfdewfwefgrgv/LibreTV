import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildAliyunDypnsRequest,
  readAliyunDypnsConfig,
  sendAliyunDypnsVerifyCode,
  type AliyunDypnsConfig,
} from './aliyun-dypns';

const config: AliyunDypnsConfig = {
  accessKeyId: 'test-ak',
  accessKeySecret: 'test-sk',
  signName: '恒创联众',
  templateCode: '100001',
  region: 'cn-hangzhou',
  endpoint: 'dypnsapi.aliyuncs.com',
  minutes: '5',
};

describe('阿里云号码认证短信认证签名', () => {
  it('构造 SendSmsVerifyCode 请求并带齐赠送签名/模板参数', () => {
    const req = buildAliyunDypnsRequest({
      config,
      phone: '13800138000',
      nonce: 'nonce-1',
      timestamp: '2026-12-17T09:00:00Z',
    });
    const url = new URL(req.url);
    expect(url.origin).toBe('https://dypnsapi.aliyuncs.com');
    expect(url.searchParams.get('Action')).toBe('SendSmsVerifyCode');
    expect(url.searchParams.get('Version')).toBe('2017-05-25');
    expect(url.searchParams.get('PhoneNumber')).toBe('13800138000');
    expect(url.searchParams.get('SignName')).toBe('恒创联众');
    expect(url.searchParams.get('TemplateCode')).toBe('100001');
    expect(url.searchParams.get('ReturnVerifyCode')).toBe('true');
    expect(url.searchParams.get('CodeLength')).toBe('6');
    expect(url.searchParams.get('CodeType')).toBe('1');
    expect(url.searchParams.get('ValidTime')).toBe('300');
    expect(JSON.parse(url.searchParams.get('TemplateParam') || '')).toEqual({ code: '##code##', min: '5' });

    // 按 RPC 规则复算 HMAC-SHA1 签名，确保 URL 内 Signature 正确
    const expectedSig = crypto
      .createHmac('sha1', `${config.accessKeySecret}&`)
      .update(req.stringToSign)
      .digest('base64');
    expect(url.searchParams.get('Signature')).toBe(expectedSig);
  });

  it('四项必填齐全才认为已配置，缺一项返回 null', () => {
    vi.stubEnv('ALIYUN_DYPNS_ACCESS_KEY_ID', 'ak');
    vi.stubEnv('ALIYUN_DYPNS_ACCESS_KEY_SECRET', 'sk');
    vi.stubEnv('ALIYUN_DYPNS_SIGN_NAME', '恒创联众');
    vi.stubEnv('ALIYUN_DYPNS_TEMPLATE_CODE', '100001');
    expect(readAliyunDypnsConfig()?.minutes).toBe('5');

    vi.stubEnv('ALIYUN_DYPNS_TEMPLATE_CODE', '');
    expect(readAliyunDypnsConfig()).toBeNull();
    vi.unstubAllEnvs();
  });

  afterEach(() => vi.unstubAllEnvs());

  it('解析 OK 响应并返回阿里云生成的 VerifyCode', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ Code: 'OK', Model: { VerifyCode: '654321' } }), { status: 200 }))
    );
    await expect(sendAliyunDypnsVerifyCode(config, '13800138000')).resolves.toBe('654321');
  });

  it('失败时透出阿里云错误码与 RequestId', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ Code: 'FUNCTION_NOT_OPENED', Message: '未开通', RequestId: 'req-9' }), {
            status: 200,
          })
      )
    );
    await expect(sendAliyunDypnsVerifyCode(config, '13800138000')).rejects.toThrow(
      /FUNCTION_NOT_OPENED.*未开通.*RequestId=req-9/
    );
    vi.unstubAllGlobals();
  });
});