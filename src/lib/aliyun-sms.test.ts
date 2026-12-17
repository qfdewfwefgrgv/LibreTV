import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildAliyunSmsRequest,
  buildAliyunTemplateParam,
  parseEndpoint,
  percentEncode,
  readAliyunSmsConfig,
  type AliyunSmsConfig,
} from './aliyun-sms';

const config: AliyunSmsConfig = {
  accessKeyId: 'test-ak',
  accessKeySecret: 'test-sk',
  signName: '影视测试签名',
  templateCode: 'SMS_123456',
  endpoint: 'dysmsapi.aliyuncs.com',
  codeParam: 'code',
  minutesParam: 'min',
};

const date = '2026-12-17T09:00:00Z';
const nonce = 'fixed-nonce-0001';
const EMPTY_BODY_HASH = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

function request(extra: Partial<Parameters<typeof buildAliyunSmsRequest>[0]> = {}) {
  return buildAliyunSmsRequest({
    config,
    phone: '13900000000',
    templateParam: '{"code":"123456"}',
    date,
    nonce,
    ...extra,
  });
}

describe('阿里云短信 V3 签名', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('接口地址默认 https，也支持显式 http 内网地址', () => {
    expect(parseEndpoint('dysmsapi.aliyuncs.com')).toEqual({ scheme: 'https', host: 'dysmsapi.aliyuncs.com' });
    expect(parseEndpoint('http://127.0.0.1:8787')).toEqual({ scheme: 'http', host: '127.0.0.1:8787' });
    expect(parseEndpoint('https://dysmsapi.aliyuncs.com/')).toEqual({
      scheme: 'https',
      host: 'dysmsapi.aliyuncs.com',
    });
  });

  it('RFC3986 编码符合官方规则', () => {
    expect(percentEncode('a b*c~!_.-')).toBe('a%20b%2Ac~%21_.-');
    expect(percentEncode('影视测试签名')).toBe('%E5%BD%B1%E8%A7%86%E6%B5%8B%E8%AF%95%E7%AD%BE%E5%90%8D');
  });

  it('TemplateParam 只带模板需要的变量', () => {
    expect(buildAliyunTemplateParam(config, '123456')).toBe('{"code":"123456"}');
    expect(buildAliyunTemplateParam({ ...config, minutes: '5' }, '123456')).toBe('{"code":"123456","min":"5"}');
    expect(buildAliyunTemplateParam({ ...config, codeParam: 'verifyCode' }, '123456')).toBe('{"verifyCode":"123456"}');
  });

  it('规范化查询串按参数名排序并编码', () => {
    const { url } = request();
    expect(url).toBe(
      'https://dysmsapi.aliyuncs.com/?PhoneNumbers=13900000000' +
        '&SignName=%E5%BD%B1%E8%A7%86%E6%B5%8B%E8%AF%95%E7%AD%BE%E5%90%8D' +
        '&TemplateCode=SMS_123456&TemplateParam=%7B%22code%22%3A%22123456%22%7D'
    );
  });

  it('按 ACS3-HMAC-SHA256 生成 CanonicalRequest 和 Authorization', () => {
    const { canonicalRequest, headers } = request();
    const lines = canonicalRequest.split('\n');
    expect(lines[0]).toBe('POST');
    expect(lines[1]).toBe('/');
    expect(lines[2]).toContain('PhoneNumbers=13900000000');
    expect(lines.slice(3, 9).join('\n')).toContain('host:dysmsapi.aliyuncs.com\n');
    expect(headers['x-acs-version']).toBe('2017-05-25');
    expect(headers['x-acs-action']).toBe('SendSms');
    expect(headers['x-acs-content-sha256']).toBe(EMPTY_BODY_HASH);
    expect(headers['x-acs-date']).toBe(date);

    const signedHeaders = 'host;x-acs-action;x-acs-content-sha256;x-acs-date;x-acs-signature-nonce;x-acs-version';
    expect(headers.Authorization).toContain(`Credential=test-ak,SignedHeaders=${signedHeaders}`);
    const stringToSign = `ACS3-HMAC-SHA256\n${crypto.createHash('sha256').update(canonicalRequest).digest('hex')}`;
    const signature = crypto.createHmac('sha256', 'test-sk').update(stringToSign, 'utf8').digest('hex');
    expect(headers.Authorization).toBe(
      `ACS3-HMAC-SHA256 Credential=test-ak,SignedHeaders=${signedHeaders},Signature=${signature}`
    );
  });

  it('请求参数变化会改变签名', () => {
    expect(request().headers.Authorization).not.toBe(request({ templateParam: '{"code":"654321"}' }).headers.Authorization);
  });

  it('STS 临时凭证加入签名头', () => {
    const { headers, canonicalRequest } = request({ config: { ...config, securityToken: 'sts-token' } });
    expect(headers['x-acs-security-token']).toBe('sts-token');
    expect(headers.Authorization).toContain('x-acs-security-token');
    expect(canonicalRequest).toContain('x-acs-security-token:sts-token');
  });

  it('四项必填缺失时视为未配置', () => {
    vi.stubEnv('ALIYUN_SMS_ACCESS_KEY_ID', 'ak');
    vi.stubEnv('ALIYUN_SMS_ACCESS_KEY_SECRET', 'sk');
    vi.stubEnv('ALIYUN_SMS_SIGN_NAME', '签名');
    expect(readAliyunSmsConfig()).toBeNull();
  });

  it('支持环境变量别名与自定义模板变量名', () => {
    vi.stubEnv('ALIYUN_ACCESS_KEY_ID', 'ak');
    vi.stubEnv('ALIYUN_ACCESS_KEY_SECRET', 'sk');
    vi.stubEnv('ALIYUN_SMS_SIGN_NAME', '签名');
    vi.stubEnv('ALIYUN_SMS_TEMPLATE_ID', 'SMS_1');
    vi.stubEnv('ALIYUN_SMS_CODE_PARAM', 'verifyCode');
    vi.stubEnv('ALIYUN_SMS_TEMPLATE_MINUTES', '5');
    const parsed = readAliyunSmsConfig();
    expect(parsed?.templateCode).toBe('SMS_1');
    expect(parsed?.codeParam).toBe('verifyCode');
    expect(buildAliyunTemplateParam(parsed!, '111111')).toBe('{"verifyCode":"111111","min":"5"}');
  });
});
