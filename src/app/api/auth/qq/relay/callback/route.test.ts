import { afterEach, describe, expect, it, vi } from 'vitest';
import { SESSION_COOKIE } from '@/lib/auth';
import { GET } from './route';

afterEach(() => vi.unstubAllGlobals());

describe('第三方 QQ 中转回调已下线', () => {
  it('直接访问 /api/auth/qq/relay/callback 拒绝签发会话且不请求第三方域名', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await GET(new Request('https://dianying.online/api/auth/qq/relay/callback?code=stolen-code'));
    expect(res.status).toBe(410);
    expect(res.cookies.get(SESSION_COOKIE)).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
