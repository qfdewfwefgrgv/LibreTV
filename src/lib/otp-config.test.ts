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

  it('把腾讯云短信变量传进容器', () => {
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
