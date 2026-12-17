import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const compose = readFileSync(path.resolve(process.cwd(), 'docker-compose.yml'), 'utf8');
const example = readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');

describe('验证码部署配置', () => {
  it('把 SMTP 变量传进容器', () => {
    for (const name of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM']) {
      expect(compose).toContain(`- ${name}=`);
      expect(example).toContain(`${name}=`);
    }
  });

  it('把阿里云号码认证短信认证变量传进容器', () => {
    for (const name of [
      'ALIYUN_DYPNS_ACCESS_KEY_ID',
      'ALIYUN_DYPNS_ACCESS_KEY_SECRET',
      'ALIYUN_DYPNS_SIGN_NAME',
      'ALIYUN_DYPNS_TEMPLATE_CODE',
      'ALIYUN_DYPNS_REGION',
      'ALIYUN_DYPNS_ENDPOINT',
      'ALIYUN_DYPNS_TEMPLATE_MINUTES',
    ]) {
      expect(compose).toContain(`- ${name}=`);
      expect(example).toContain(`${name}=`);
    }
  });

  it('把阿里云短信服务变量传进容器', () => {
    for (const name of [
      'ALIYUN_SMS_ACCESS_KEY_ID',
      'ALIYUN_SMS_ACCESS_KEY_SECRET',
      'ALIYUN_SMS_SIGN_NAME',
      'ALIYUN_SMS_TEMPLATE_CODE',
      'ALIYUN_SMS_ENDPOINT',
      'ALIYUN_SMS_CODE_PARAM',
      'ALIYUN_SMS_MINUTES_PARAM',
      'ALIYUN_SMS_TEMPLATE_MINUTES',
      'ALIYUN_SMS_SECURITY_TOKEN',
    ]) {
      expect(compose).toContain(`- ${name}=`);
      expect(example).toContain(`${name}=`);
    }
  });

  it('兼容旧的腾讯云短信变量传进容器', () => {
    for (const name of [
      'TENCENT_SMS_SECRET_ID',
      'TENCENT_SMS_SECRET_KEY',
      'TENCENT_SMS_SDK_APP_ID',
      'TENCENT_SMS_SIGN_NAME',
      'TENCENT_SMS_TEMPLATE_ID',
      'TENCENT_SMS_REGION',
      'TENCENT_SMS_TEMPLATE_MINUTES',
    ]) {
      expect(compose).toContain(`- ${name}=`);
      expect(example).toContain(`${name}=`);
    }
  });
});
