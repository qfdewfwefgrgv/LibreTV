import { describe, expect, it } from 'vitest';
import { POST } from './route';

/**
 * 发送验证码不再要求图形验证码。
 * 图片验证码是一次性的，只在点击登录时校验。
 */

function send(body: unknown) {
  return POST(
    new Request('http://localhost/api/auth/code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  );
}

describe('POST /api/auth/code', () => {
  it('只填手机号就能发送，不需要图片验证码', async () => {
    const res = await send({ channel: 'sms', target: '13800138000' });
    const data = (await res.json()) as { success?: boolean; devMode?: boolean; error?: string };
    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.devMode).toBe(true);
    expect(data.error).toBeUndefined();
  });

  it('没填手机号时拒绝，且不会提示图片验证码', async () => {
    const res = await send({ channel: 'sms', target: '   ' });
    const data = (await res.json()) as { success?: boolean; error?: string; captcha?: boolean };
    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
    expect(data.error).toBe('请输入手机号');
    expect(data.captcha).toBeUndefined();
  });

  it('手机号格式不对时拒绝，且不要求图片验证码', async () => {
    const res = await send({ channel: 'sms', target: '12345' });
    const data = (await res.json()) as { error?: string; captcha?: boolean };
    expect(res.status).toBe(400);
    expect(data.error).toContain('手机号格式不正确');
    expect(data.captcha).toBeUndefined();
  });

  it('拒绝跨站发送验证码请求', async () => {
    const res = await POST(
      new Request('http://localhost/api/auth/code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Sec-Fetch-Site': 'cross-site',
          'x-real-ip': '203.0.113.10',
        },
        body: JSON.stringify({ channel: 'sms', target: '13800138088' }),
      })
    );
    expect(res.status).toBe(403);
  });

  it('同一 IP 短时间内连续轰炸验证码时触发 429 限流', async () => {
    let lastStatus = 0;
    for (let i = 0; i < 11; i++) {
      const res = await POST(
        new Request('http://localhost/api/auth/code', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-real-ip': '203.0.113.99',
          },
          body: JSON.stringify({ channel: 'sms', target: `138001381${String(i).padStart(2, '0')}` }),
        })
      );
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });
});
