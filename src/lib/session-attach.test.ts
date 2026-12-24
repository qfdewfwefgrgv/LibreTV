import { describe, expect, it } from 'vitest';
import { clientIp } from './session-attach';

describe('clientIp', () => {
  it('优先使用反向代理写入的 X-Real-IP，忽略客户端伪造的 X-Forwarded-For', () => {
    const req = new Request('https://dianying.online/api/auth', {
      headers: {
        'x-forwarded-for': '1.2.3.4, 8.8.8.8',
        'x-real-ip': '9.9.9.9',
      },
    });
    expect(clientIp(req)).toBe('9.9.9.9');
  });

  it('没有 X-Real-IP 时取 X-Forwarded-For 最后一跳', () => {
    const req = new Request('https://dianying.online/api/auth', {
      headers: { 'x-forwarded-for': '1.2.3.4, 8.8.8.8' },
    });
    expect(clientIp(req)).toBe('8.8.8.8');
  });
});
