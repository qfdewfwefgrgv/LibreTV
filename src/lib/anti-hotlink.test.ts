import { describe, expect, it } from 'vitest';
import { guardAntiHotlink, isExternalHotlink } from './anti-hotlink';

describe('anti-hotlink 防外站盗链与白嫖守卫', () => {
  it('同源站点与 www 变体正常放行', () => {
    const req = new Request('https://www.dianying.online/api/proxy?url=https://a.com/1.m3u8', {
      headers: {
        host: 'www.dianying.online',
        referer: 'https://dianying.online/watch?id=1',
        'sec-fetch-site': 'same-site',
      },
    });
    expect(isExternalHotlink(req)).toBe(false);
    expect(guardAntiHotlink(req)).toBeNull();
  });

  it('Tauri 客户端（Android / Windows）正常放行', () => {
    const req = new Request('https://www.dianying.online/api/proxy?url=https://a.com/1.m3u8', {
      headers: {
        host: 'www.dianying.online',
        origin: 'https://tauri.localhost',
      },
    });
    expect(isExternalHotlink(req)).toBe(false);
  });

  it('第三方网站携带外部 Referer 或 Origin 时拦截 403', () => {
    const req = new Request('https://www.dianying.online/api/proxy?url=https://a.com/1.m3u8', {
      headers: {
        host: 'www.dianying.online',
        referer: 'https://evil-leech-site.com/player.html',
      },
    });
    expect(isExternalHotlink(req)).toBe(true);
    const res = guardAntiHotlink(req);
    expect(res?.status).toBe(403);
  });

  it('外站隐藏 Referer 但携带 Sec-Fetch-Site: cross-site 时依然拦截 403', () => {
    const req = new Request('https://www.dianying.online/api/proxy?url=https://a.com/1.m3u8', {
      headers: {
        host: 'www.dianying.online',
        'sec-fetch-site': 'cross-site',
      },
    });
    expect(isExternalHotlink(req)).toBe(true);
    expect(guardAntiHotlink(req)?.status).toBe(403);
  });

  it('无 Referer/Origin 的原生播放器与服务端自检正常放行', () => {
    const req = new Request('https://www.dianying.online/api/proxy?url=https://a.com/1.m3u8', {
      headers: { host: 'www.dianying.online' },
    });
    expect(isExternalHotlink(req)).toBe(false);
  });
});
