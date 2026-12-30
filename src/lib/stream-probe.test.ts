/**
 * 换源测速模块单测：只用假 fetch，不发真实请求。
 * 关注三件事——分片地址怎么解析、体积怎么从 Content-Range 推算、
 * 以及任何异常都必须降级成 ok:false（换源面板不能被一个坏源拖死）。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatProbeEta,
  formatProbeKbps,
  formatProbeSize,
  probeStream,
} from './stream-probe';

interface FakeInit {
  /** 响应体字节数（用于吞吐样本） */
  bytes?: number;
  status?: number;
  headers?: Record<string, string>;
  /** 播放列表正文 */
  text?: string;
}

/** 只实现 probeStream 真正用到的那几个成员，其余按 Response 断言即可 */
function fakeResponse(url: string, init: FakeInit): Response {
  const body = new Uint8Array(init.bytes ?? 0);
  const headers = new Map(
    Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])
  );
  return {
    ok: (init.status ?? 200) < 400,
    status: init.status ?? 200,
    url,
    headers: { get: (k: string) => headers.get(k.toLowerCase()) ?? null },
    text: async () => init.text ?? '',
    arrayBuffer: async () => body.buffer.slice(0),
    body: new ReadableStream({ start(controller) {
      if (body.byteLength) controller.enqueue(body);
      controller.close();
    } }),
  } as unknown as Response;
}

const range = (init?: RequestInit): string =>
  String(((init?.headers ?? {}) as Record<string, string>).Range ?? '');

const MEDIA = [
  '#EXTM3U',
  '#EXT-X-VERSION:3',
  '#EXT-X-TARGETDURATION:8',
  '#EXTINF:4.000,',
  'seg0.ts',
  '#EXTINF:4.000,',
  'seg1.ts',
  '#EXTINF:4.000,',
  'seg2.ts',
  '#EXT-X-ENDLIST',
].join('\n');

const EPISODE = 'https://cdn.example.com/v/1080k/hls/mixed.m3u8';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('probeStream', () => {
  it('直链只做限量 Range 取样，服务端忽略 Range 时会取消后续读取', async () => {
    const cancel = vi.fn();
    const video = 'https://cdn.example.com/video.mp4';
    vi.mocked(fetch).mockImplementation(async (_, init) => {
      if (range(init) === 'bytes=0-0') return new Response(null, { headers: { 'content-length': '2097152' } });
      return new Response(new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array(512 * 1024)); },
        cancel,
      }), { headers: { 'content-type': 'video/mp4' } });
    });
    const result = await probeStream(video);
    expect(result).toMatchObject({ ok: true, sizeMB: 2, segCount: 0 });
    expect(cancel).toHaveBeenCalledOnce();
    expect(vi.mocked(fetch).mock.calls.every(([url, init]) => url === video && Boolean(range(init)))).toBe(true);
  });
  it('普通媒体列表：解析分片、按 Content-Range 推算整集体积、给出正吞吐', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('.m3u8')) return fakeResponse(url, { text: MEDIA });
      if (range(init) === 'bytes=0-0') {
        return fakeResponse(url, {
          status: 206,
          bytes: 1,
          headers: { 'content-range': 'bytes 0-0/1048576' },
        });
      }
      return fakeResponse(url, {
        status: 206,
        bytes: 262_144,
        headers: { 'content-range': 'bytes 0-262143/1048576' },
      });
    });

    const r = await probeStream(EPISODE);
    expect(r.ok).toBe(true);
    expect(r.segCount).toBe(3);
    // 每片 1MiB × 3 片 = 3MiB
    expect(r.sizeMB).toBe(3);
    expect(r.kbps).toBeGreaterThan(0);
    const sampled = fetchMock.mock.calls.filter(([, i]) => range(i).startsWith('bytes=0-2621')).length;
    expect(sampled).toBe(3);
  });

  it('相对分片要按播放列表所在目录解析，不能按站点根目录', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('.m3u8')) return fakeResponse(url, { text: MEDIA });
      return fakeResponse(url, {
        status: 206,
        bytes: range(init) === 'bytes=0-0' ? 1 : 262_144,
        headers: { 'content-range': 'bytes 0-0/524288' },
      });
    });
    await probeStream(EPISODE);
    const segUrls = fetchMock.mock.calls.map(([i]) => String(i)).filter((u) => u.endsWith('.ts'));
    expect(segUrls.length).toBeGreaterThan(0);
    expect(segUrls.every((u) => u.startsWith('https://cdn.example.com/v/1080k/hls/seg'))).toBe(true);
  });

  it('master 播放列表要跟进第一个变体再取分片', async () => {
    const fetchMock = vi.mocked(fetch);
    const master = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=1920x1080',
      '1080k/hls/mixed.m3u8',
    ].join('\n');
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('master.m3u8')) return fakeResponse(url, { text: master });
      if (url.endsWith('mixed.m3u8')) return fakeResponse(url, { text: MEDIA });
      return fakeResponse(url, {
        status: 206,
        bytes: range(init) === 'bytes=0-0' ? 1 : 262_144,
        headers: { 'content-range': 'bytes 0-0/524288' },
      });
    });
    const r = await probeStream('https://cdn.example.com/v/master.m3u8');
    expect(r.ok).toBe(true);
    expect(r.segCount).toBe(3);
    const hit = fetchMock.mock.calls.map(([i]) => String(i)).some((u) => u.includes('1080k/hls/mixed.m3u8'));
    expect(hit).toBe(true);
  });

  it('直连被 CORS 挡住时自动改用 /api/proxy 再试', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (!url.includes('/api/proxy')) throw new TypeError('Failed to fetch');
      if (url.includes('mixed.m3u8')) {
        // 代理会把分片重写成同源代理地址
        return fakeResponse(url, {
          text: ['#EXTM3U', '#EXTINF:4.000,', '/api/proxy?url=https%3A%2F%2Fcdn.example.com%2Fv%2Fseg.ts'].join('\n'),
        });
      }
      return fakeResponse(url, {
        status: 206,
        bytes: range(init) === 'bytes=0-0' ? 1 : 65_536,
        headers: { 'content-range': 'bytes 0-65535/131072' },
      });
    });
    const r = await probeStream(EPISODE);
    expect(r.ok).toBe(true);
    expect(r.segCount).toBe(1);
    expect(fetchMock.mock.calls.map(([i]) => String(i)).some((u) => u.includes('/api/proxy?url='))).toBe(true);
  });

  it('源站一个字节都不回时返回 ok:false，不抛异常', async () => {
    vi.mocked(fetch).mockImplementation(async (input) =>
      fakeResponse(String(input), { text: MEDIA })
    );
    const r = await probeStream(EPISODE);
    expect(r.ok).toBe(false);
    expect(r.kbps).toBe(0);
    expect(r.sizeMB).toBe(0);
  });

  it('播放列表完全拉不到也返回 ok:false', async () => {
    vi.mocked(fetch).mockRejectedValue(new Error('boom'));
    const r = await probeStream(EPISODE);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('播放列表拉取失败');
  });

  it('外部已取消时立即短路，一个请求都不发', async () => {
    const fetchMock = vi.mocked(fetch);
    const ac = new AbortController();
    ac.abort();
    const r = await probeStream(EPISODE, { signal: ac.signal });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('已取消');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('没有 Content-Range 时不报错，体积退化为按样本长度估算', async () => {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('.m3u8')) return fakeResponse(url, { text: MEDIA });
      return fakeResponse(url, {
        status: 200,
        bytes: range(init) === 'bytes=0-0' ? 1 : 123_456,
        headers: { 'content-length': String(range(init) === 'bytes=0-0' ? 1 : 123_456) },
      });
    });
    const r = await probeStream(EPISODE);
    expect(r.ok).toBe(true);
    expect(r.kbps).toBeGreaterThan(0);
    expect(Number.isFinite(r.sizeMB)).toBe(true);
  });
});

describe('格式化标签', () => {
  it('吞吐、体积、ETA 的显示口径', () => {
    expect(formatProbeKbps(0)).toBe('—');
    expect(formatProbeKbps(820)).toBe('820KB/s');
    expect(formatProbeKbps(2048)).toBe('2.0MB/s');
    expect(formatProbeSize(0)).toBe('');
    expect(formatProbeSize(740)).toBe('≈740MB');
    expect(formatProbeSize(3379)).toBe('≈3.3GB');
    expect(formatProbeEta(0, 0)).toBe('');
    expect(formatProbeEta(1, 1024)).toBe('约1秒');
    expect(formatProbeEta(3349, 837)).toBe('约68分钟');
    expect(formatProbeEta(3349, 100)).toBe('约9.5小时');
  });
});
