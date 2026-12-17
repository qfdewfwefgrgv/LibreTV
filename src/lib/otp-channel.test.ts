import { afterEach, describe, expect, it, vi } from 'vitest';
import { channelConfigured, isAliyunDypnsConfigured, isAliyunSmsConfigured, isSmsConfigured } from './otp';

describe('短信通道能力判定', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('只配阿里云号码认证四项就能开启手机验证码', () => {
    vi.stubEnv('ALIYUN_DYPNS_ACCESS_KEY_ID', 'ak');
    vi.stubEnv('ALIYUN_DYPNS_ACCESS_KEY_SECRET', 'sk');
    vi.stubEnv('ALIYUN_DYPNS_SIGN_NAME', '恒创联众');
    vi.stubEnv('ALIYUN_DYPNS_TEMPLATE_CODE', '100001');
    vi.stubEnv('ALIYUN_SMS_ACCESS_KEY_ID', '');
    vi.stubEnv('TENCENT_SMS_SECRET_ID', '');
    expect(isAliyunDypnsConfigured()).toBe(true);
    expect(isSmsConfigured()).toBe(true);
    expect(channelConfigured('sms')).toBe(true);
  });

  it('只配阿里云四项就能开启手机验证码', () => {
    vi.stubEnv('SMTP_HOST', '');
    vi.stubEnv('ALIYUN_DYPNS_ACCESS_KEY_ID', '');
    vi.stubEnv('ALIYUN_SMS_ACCESS_KEY_ID', 'ak');
    vi.stubEnv('ALIYUN_SMS_ACCESS_KEY_SECRET', 'sk');
    vi.stubEnv('ALIYUN_SMS_SIGN_NAME', '已审核签名');
    vi.stubEnv('ALIYUN_SMS_TEMPLATE_CODE', 'SMS_1');
    expect(isAliyunSmsConfigured()).toBe(true);
    expect(isSmsConfigured()).toBe(true);
    expect(channelConfigured('sms')).toBe(true);
    expect(channelConfigured('email')).toBe(false);
  });

  it('阿里云缺项时仍可由旧的腾讯云变量兜底', () => {
    vi.stubEnv('ALIYUN_SMS_ACCESS_KEY_ID', 'ak');
    vi.stubEnv('TENCENT_SMS_SECRET_ID', 'tc-id');
    vi.stubEnv('TENCENT_SMS_SECRET_KEY', 'tc-key');
    vi.stubEnv('TENCENT_SMS_SDK_APP_ID', '1400000000');
    vi.stubEnv('TENCENT_SMS_SIGN_NAME', '签名');
    vi.stubEnv('TENCENT_SMS_TEMPLATE_ID', 'SMS_1');
    expect(isAliyunSmsConfigured()).toBe(false);
    expect(isSmsConfigured()).toBe(true);
  });
});
