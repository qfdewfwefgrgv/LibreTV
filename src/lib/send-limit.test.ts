import { describe, expect, it } from 'vitest';
import { checkSendLimit, requestIp } from './send-limit';

/**
 * 发送端限流单测：图形验证码挪到最终提交后，发送接口靠这里的限流兜住付费短信通道。
 * 注意进程内状态在用例间共享，用不同 IP 隔离。
 */
describe('requestIp', () => {
  it('优先取 x-forwarded-for 首段，其次 x-real-ip，最后 unknown', () => {
    expect(requestIp(new Request('http://x', { headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' } }))).toBe('1.2.3.4');
    expect(requestIp(new Request('http://x', { headers: { 'x-real-ip': '9.9.9.9' } }))).toBe('9.9.9.9');
    expect(requestIp(new Request('http://x'))).toBe('unknown');
  });
});

describe('checkSendLimit', () => {
  it('同一 IP 同一目标可重发至 10 次，第 11 次拒绝', () => {
    const ip = `test-ip-${Date.now()}-a`;
    const target = 'email:same@example.com';
    for (let i = 0; i < 10; i += 1) {
      expect(checkSendLimit(ip, target).ok).toBe(true);
    }
    const blocked = checkSendLimit(ip, target);
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toMatch(/频繁/);
  });

  it('同一 IP 最多 5 个不同目标', () => {
    const ip = `test-ip-${Date.now()}-b`;
    for (let i = 0; i < 5; i += 1) {
      expect(checkSendLimit(ip, `sms:1380000000${i}`).ok).toBe(true);
    }
    // 第 6 个新目标被拒（但同一旧目标仍可重发）
    expect(checkSendLimit(ip, 'sms:13800009999').ok).toBe(false);
    expect(checkSendLimit(ip, 'sms:13800000000').ok).toBe(true);
  });

  it('不同 IP 互不干扰', () => {
    const ipA = `test-ip-${Date.now()}-c`;
    const ipB = `test-ip-${Date.now()}-d`;
    for (let i = 0; i < 10; i += 1) checkSendLimit(ipA, `email:a${i}@x.com`);
    expect(checkSendLimit(ipB, 'email:b@x.com').ok).toBe(true);
  });
});
