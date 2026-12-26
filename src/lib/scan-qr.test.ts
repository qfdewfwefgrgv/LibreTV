import { describe, expect, it } from 'vitest';
import { allowedScanTarget } from './scan-qr';

describe('screenshot QR recognition', () => {
  it('只接受本站扫码登录地址，识别后才能跳去 QQ 确认', () => {
    expect(allowedScanTarget('https://dianying.online/login/qq-scan?ticket=abc', 'https://dianying.online')).toBe(
      'https://dianying.online/login/qq-scan?ticket=abc'
    );
    expect(allowedScanTarget('https://www.dianying.online/login/qq-scan?ticket=abc', 'https://dianying.online')).toBe(
      'https://dianying.online/login/qq-scan?ticket=abc'
    );
    expect(allowedScanTarget('https://evil.example/login/qq-scan?ticket=abc', 'https://dianying.online')).toBe('');
    expect(allowedScanTarget('https://dianying.online/watch?id=1', 'https://dianying.online')).toBe('');
  });
});
