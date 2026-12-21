import { afterEach, describe, expect, it, vi } from 'vitest';
import { decryptSegment, PauseResumeController, runDownloadJob, segmentUrlCandidates, stripTsContainerPrefix, type DownloadJobOptions, type DownloadProgress } from './m3u8-downloader';
import { parseM3u8Playlist } from './m3u8-parse';

const KEY = crypto.getRandomValues(new Uint8Array(16));
const asBuf = (v: Uint8Array): BufferSource => v.buffer as ArrayBuffer;
const PLAINTEXT = crypto.getRandomValues(new Uint8Array(188 * 3));

async function encryptForIv(plaintext: BufferSource, iv: Uint8Array): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey('raw', asBuf(KEY), 'AES-CBC', false, ['encrypt']);
  return crypto.subtle.encrypt({ name: 'AES-CBC', iv: asBuf(iv) }, cryptoKey, plaintext);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('decryptSegment', () => {
  it('显式 IV：密文往返还原明文', async () => {
    const cipher = await encryptForIv(PLAINTEXT, new Uint8Array(16).fill(0xab));
    const out = await decryptSegment(cipher, asBuf(KEY), 'ab'.repeat(16), 0, 0);
    expect(new Uint8Array(out)).toEqual(PLAINTEXT);
  });

  it('无 IV 属性：IV = mediaSequence + 分片序号（16 字节大端），逐分片递增', async () => {
    // 分片 0（媒体序列号 5 → IV=5）与分片 1（IV=6）用各自正确的 IV 加密
    const ivOf = (seq: number) => {
      const iv = new Uint8Array(16);
      iv[15] = seq;
      return iv;
    };
    const cipher0 = await encryptForIv(PLAINTEXT, ivOf(5));
    const cipher1 = await encryptForIv(PLAINTEXT, ivOf(6));

    const out0 = await decryptSegment(cipher0, asBuf(KEY), undefined, 5, 0);
    expect(new Uint8Array(out0)).toEqual(PLAINTEXT);
    const out1 = await decryptSegment(cipher1, asBuf(KEY), undefined, 5, 1);
    expect(new Uint8Array(out1)).toEqual(PLAINTEXT);
  });

  it('回归：旧实现恒用零向量 IV——对非零序列号分片解密必然失败', async () => {
    // 分片按正确 IV=6 加密；旧实现对无 IV 属性的 KEY 恒用零向量 → 解不出明文
    const cipher = await encryptForIv(PLAINTEXT, ivOf6());
    const zeroIv = '00'.repeat(16);
    const out = await decryptSegment(cipher, asBuf(KEY), zeroIv, 5, 1).catch(
      () => new ArrayBuffer(0)
    );
    const same =
      out.byteLength === PLAINTEXT.byteLength &&
      new Uint8Array(out).every((b, i) => b === PLAINTEXT[i]);
    expect(same).toBe(false);
  });
});

function ivOf6(): Uint8Array {
  const iv = new Uint8Array(16);
  iv[15] = 6;
  return iv;
}

describe('parseM3u8Playlist · mediaSequence 与 AES URI 绝对化', () => {
  it('解析 EXT-X-MEDIA-SEQUENCE，AES key 相对地址转绝对', async () => {
    const playlist = [
      '#EXTM3U',
      '#EXT-X-MEDIA-SEQUENCE:15',
      '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
      '#EXTINF:4,',
      'seg0.ts',
      '#EXTINF:4,',
      'seg1.ts',
    ].join('\n');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(playlist, { status: 200 }))
    );

    const parsed = await parseM3u8Playlist('https://cdn.example.com/live/index.m3u8');
    expect(parsed.mediaSequence).toBe(15);
    expect(parsed.aesConf?.uri).toBe('https://cdn.example.com/live/key.bin');
    expect(parsed.segments).toHaveLength(2);
    expect(parsed.segments[0].url).toBe('https://cdn.example.com/live/seg0.ts');
  });

  it('缺省 MEDIA-SEQUENCE 时为 0', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('#EXTM3U\n#EXTINF:4,\nseg.ts', { status: 200 }))
    );
    const parsed = await parseM3u8Playlist('https://cdn.example.com/a.m3u8');
    expect(parsed.mediaSequence).toBe(0);
  });
});

const PLAYLIST = [
  '#EXTM3U',
  '#EXT-X-VERSION:3',
  '#EXT-X-TARGETDURATION:6',
  '#EXT-X-PLAYLIST-TYPE:VOD',
  '#EXTINF:4,',
  's0.ts',
  '#EXTINF:4,',
  's1.ts',
  '#EXTINF:4,',
  's2.ts',
  '#EXT-X-ENDLIST',
].join('\n');

/** 极简 Cache Storage 替身：只实现 runDownloadJob 用到的 match/put/keys/delete */
function stubCaches(onPut?: () => Promise<void>): void {
  const store = new Map<string, ArrayBuffer>();
  const cache = {
    match: async (req: Request) => {
      const hit = store.get(req.url);
      return hit ? new Response(hit.slice(0)) : undefined;
    },
    put: async (req: Request, res: Response) => {
      if (onPut) {
        await onPut();
        return;
      }
      store.set(req.url, await res.arrayBuffer());
    },
    keys: async () => [...store.keys()].map((u) => new Request(u)),
    delete: async (req: Request) => store.delete(req.url),
  };
  vi.stubGlobal('caches', { open: async () => cache });
}

function jobOptions(overrides: Partial<DownloadJobOptions> = {}): DownloadJobOptions {
  return {
    taskId: 'task-1',
    url: 'https://cdn.example.com/index.m3u8',
    title: '测试剧集',
    format: 'TS',
    concurrency: 1,
    signal: new AbortController().signal,
    pause: new PauseResumeController(),
    onProgress: () => {},
    target: { kind: 'memory', write: async () => {}, close: async () => {}, abort: async () => {} },
    ...overrides,
  };
}

describe('runDownloadJob · 源站缺片与存储错误', () => {
  it('分片 404：先重取一次播放列表换签名地址，仍缺才判失败并提示换源', async () => {
    stubCaches();
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        if (url.endsWith('s1.ts')) return new Response('', { status: 404 });
        return new Response(new Uint8Array([0x47, 0x40, 0x11, 0x10]), { status: 200 });
      })
    );

    const job = runDownloadJob(jobOptions());
    await expect(job).rejects.toThrow(/分片 2 源站缺失/);
    await expect(job).rejects.toThrow(/建议更换来源/);
    // 采集站的签名地址会过期，所以第一个 4xx 不再直接判死：重取列表后用同址再试一次。
    // 列表地址返回的还是同一份（分片名未变），因此第二次仍 404 就确定是源站缺片。
    expect(calls.filter((u) => u.endsWith('.ts'))).toEqual([
      'https://cdn.example.com/s0.ts',
      'https://cdn.example.com/s1.ts',
      'https://cdn.example.com/s1.ts',
    ]);
    // 只重取一次，不会为同一个坏分片反复刷列表
    expect(calls.filter((u) => u.endsWith('index.m3u8'))).toHaveLength(3);
    // 整集已判失败，后续分片不再耗流量
    expect(calls.some((u) => u.endsWith('s2.ts'))).toBe(false);
  });

  it('5xx 仍走退避重试，重试耗尽后才失败', async () => {
    stubCaches();
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
      return new Response('', { status: 503 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const job = runDownloadJob(jobOptions());
    const assertion = expect(job).rejects.toThrow(/已重试 3 次/);
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;

    const segCalls = fetchMock.mock.calls.filter(([input]) => String(input).endsWith('.ts'));
    expect(segCalls).toHaveLength(3);
    vi.useRealTimers();
  });

  it('缓存写入失败（如配额不足）时给出可读提示', async () => {
    stubCaches(async () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        return new Response(new Uint8Array([0x47]), { status: 200 });
      })
    );

    await expect(runDownloadJob(jobOptions())).rejects.toThrow(/存储空间可能不足/);
  });

  it('环境无 Cache Storage（HTTP 访问 / 老浏览器）：退化为串行边下边写而非直接失败', async () => {
    // 不提供 caches：等价于非安全上下文。旧行为是抛「不支持浏览器缓存」，
    // 现改为串行下载 + 立即写出（无断点、并发 1），功能仍可用
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        return new Response(new Uint8Array([0x47]), { status: 200 });
      })
    );
    const written: number[] = [];
    const progress: DownloadProgress[] = [];

    await runDownloadJob(
      jobOptions({
        target: {
          kind: 'memory',
          write: async (d) => void written.push(d.byteLength),
          close: async () => {},
          abort: async () => {},
        },
        onProgress: (p) => progress.push(p),
      })
    );

    expect(written).toHaveLength(3);
    expect(progress.at(-1)?.status).toBe('done');
  });

  it('支持文件写入时，先写出一段再请求下一段，即使有分片缓存也不保存双份影片', async () => {
    const writeCache = vi.fn(async () => {});
    stubCaches(writeCache);
    const events: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('.m3u8')) return new Response(PLAYLIST);
      events.push(url.split('/').at(-1)!);
      return new Response(Uint8Array.of(0x47));
    }));
    const unsupported = vi.spyOn(AbortSignal, 'any').mockImplementation(() => {
      throw new Error('旧 WebView 没有 AbortSignal.any');
    });
    try {
      await runDownloadJob(jobOptions({
        target: {
          kind: 'app-library',
          diskBacked: true,
          write: async () => { events.push('write'); },
          close: async () => {},
          abort: async () => {},
        },
      }));
    } finally {
      unsupported.mockRestore();
    }
    expect(events).toEqual(['s0.ts', 'write', 's1.ts', 'write', 's2.ts', 'write']);
    expect(writeCache).not.toHaveBeenCalled();
  });

  it('直链先用 Content-Length 检查配额，空间不足时不写入数据', async () => {
    const write = vi.fn();
    const prepare = vi.fn(async () => { throw new Error('设备存储空间不足'); });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(Uint8Array.of(1), {
      headers: { 'content-type': 'video/mp4', 'content-length': '250000000' },
    })));
    await expect(runDownloadJob(jobOptions({
      target: { kind: 'app-library', diskBacked: true, prepare, write, close: vi.fn(), abort: vi.fn() },
    }))).rejects.toThrow('设备存储空间不足');
    expect(prepare).toHaveBeenCalledWith(250000000);
    expect(write).not.toHaveBeenCalled();
  });

  it('proxy 开启：m3u8 经 /api/proxy 拉取（直连被 CORS / 混合内容拦下时的兜底）', async () => {
    stubCaches();
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.startsWith('/api/proxy?')) return new Response(PLAYLIST, { status: 200 });
        return new Response(new Uint8Array([0x47]), { status: 200 });
      })
    );

    await runDownloadJob(jobOptions({ proxy: true }));

    expect(calls[0]).toBe(`/api/proxy?url=${encodeURIComponent('https://cdn.example.com/index.m3u8')}`);
    expect(calls).not.toContain('https://cdn.example.com/index.m3u8');
  });

  it('跨域或域名不可达导致的 Failed to fetch 翻译成「建议更换来源」', async () => {
    stubCaches();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    );

    await expect(runDownloadJob(jobOptions())).rejects.toThrow(
      /无法直连该来源（跨域限制或域名不可达），建议更换来源/
    );
  });

  it('HTTPS 页面遇到 http 来源时提示混合内容被拦截', async () => {
    stubCaches();
    vi.stubGlobal('location', { protocol: 'https:' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    );

    await expect(runDownloadJob(jobOptions({ url: 'http://cdn.example.com/index.m3u8' }))).rejects.toThrow(
      /混合内容被拦截/
    );
  });
});

describe('runDownloadJob · 直链影片与自动代理回退', () => {
  it('直链实际字节少于 Content-Length 时，不发布半成品', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(Uint8Array.of(1, 2), {
      headers: { 'content-type': 'video/mp4', 'content-length': '5' },
    })));
    const close = vi.fn();
    await expect(runDownloadJob(jobOptions({
      target: { kind: 'app-library', write: vi.fn(), close, abort: vi.fn() },
    }))).rejects.toThrow('影片下载不完整');
    expect(close).not.toHaveBeenCalled();
  });

  it('拒绝只返回文件一部分的 HTTP 206', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(Uint8Array.of(1, 2), {
      status: 206,
      headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-1/8', 'content-length': '2' },
    })));
    const write = vi.fn();
    const close = vi.fn();
    await expect(runDownloadJob(jobOptions({
      target: { kind: 'app-library', write, close, abort: vi.fn() },
    }))).rejects.toThrow('源站只返回了部分影片');
    expect(write).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('直链 mp4（Content-Type: video/mp4）：按文件流直接写入保存目标，不走 m3u8 分片', async () => {
    stubCaches();
    const payload = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response(payload.slice(0).buffer, {
          status: 200,
          headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(payload.byteLength) },
        });
      })
    );
    const chunks: Uint8Array[] = [];
    const progress: DownloadProgress[] = [];
    let closed = 0;
    await runDownloadJob(
      jobOptions({
        url: 'https://cdn.example.com/movie.mp4',
        format: 'MP4',
        target: {
          kind: 'memory',
          write: async (d) => void chunks.push(d),
          close: async () => { closed += 1; },
          abort: async () => {},
        },
        onProgress: (p) => progress.push(p),
      })
    );

    expect(calls).toEqual(['https://cdn.example.com/movie.mp4']);
    const total = chunks.reduce((s, c) => s + c.byteLength, 0);
    expect(total).toBe(payload.byteLength);
    expect(new Uint8Array(chunks[0]).slice(0, payload.byteLength)).toEqual(payload);
    expect(closed).toBe(1);
    expect(progress.at(-1)?.status).toBe('done');
    expect(progress.at(-1)?.percentage).toBe(100);
  });

  it('直连被跨域拦下（Failed to fetch）时自动改用 /api/proxy 重试并成功', async () => {
    stubCaches();
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url === 'https://cdn.example.com/index.m3u8') throw new TypeError('Failed to fetch');
        if (url.startsWith('/api/proxy?') && url.includes('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        return new Response(new Uint8Array([0x47, 0x41]), { status: 200 });
      })
    );
    const written: number[] = [];
    const progress: DownloadProgress[] = [];
    await runDownloadJob(
      jobOptions({
        target: {
          kind: 'memory',
          write: async (d) => void written.push(d.byteLength),
          close: async () => {},
          abort: async () => {},
        },
        onProgress: (p) => progress.push(p),
      })
    );

    expect(calls[0]).toBe('https://cdn.example.com/index.m3u8');
    expect(calls[1]).toBe(`/api/proxy?url=${encodeURIComponent('https://cdn.example.com/index.m3u8')}`);
    expect(written).toHaveLength(3);
    expect(progress.at(-1)?.status).toBe('done');
  });

  it('手机环境直链 mp4：交给浏览器原生下载，不占内存也不写保存目标', async () => {
    stubCaches();
    const payload = new Uint8Array([9, 8, 7, 6]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(payload.slice(0).buffer, {
          status: 200,
          headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(payload.byteLength) },
        })
      )
    );
    let wrote = 0;
    const handed: string[] = [];
    const progress: DownloadProgress[] = [];
    await runDownloadJob(
      jobOptions({
        url: 'https://cdn.example.com/movie.mp4',
        format: 'MP4',
        target: {
          kind: 'memory',
          write: async (d) => { wrote += d.byteLength; },
          close: async () => {},
          abort: async () => {},
        },
        onProgress: (p) => progress.push(p),
        handOffDirectFile: (u) => { handed.push(u); return true; },
      })
    );

    expect(handed).toEqual(['https://cdn.example.com/movie.mp4']);
    expect(wrote).toBe(0);
    expect(progress.at(-1)?.status).toBe('done');
  });

  it('接管回调返回 false（如桌面端）：仍按文件流写入保存目标', async () => {
    stubCaches();
    const payload = new Uint8Array([1, 1, 2, 3, 5]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(payload.slice(0).buffer, {
          status: 200,
          headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(payload.byteLength) },
        })
      )
    );
    let wrote = 0;
    await runDownloadJob(
      jobOptions({
        url: 'https://cdn.example.com/movie.mp4',
        format: 'MP4',
        target: {
          kind: 'memory',
          write: async (d) => { wrote += d.byteLength; },
          close: async () => {},
          abort: async () => {},
        },
        handOffDirectFile: () => false,
      })
    );
    expect(wrote).toBe(payload.byteLength);
  });

  it('接管回调抛异常时退回文件流，不整单失败', async () => {
    stubCaches();
    const payload = new Uint8Array([4, 4, 4]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(payload.slice(0).buffer, {
          status: 200,
          headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(payload.byteLength) },
        })
      )
    );
    let wrote = 0;
    await runDownloadJob(
      jobOptions({
        url: 'https://cdn.example.com/movie.mp4',
        format: 'MP4',
        target: {
          kind: 'memory',
          write: async (d) => { wrote += d.byteLength; },
          close: async () => {},
          abort: async () => {},
        },
        handOffDirectFile: () => { throw new Error('DOM 不可用'); },
      })
    );
    expect(wrote).toBe(payload.byteLength);
  });
});

function makeTsPackets(count: number): Uint8Array {
  const buf = new Uint8Array(count * 188);
  for (let i = 0; i < count; i++) buf[i * 188] = 0x47;
  return buf;
}

describe('stripTsContainerPrefix · 伪装成 jpeg 的 TS 分片', () => {
  it('剥掉 JPEG 文件头（75 字节）返回纯 TS', () => {
    const ts = makeTsPackets(4);
    const fake = new Uint8Array(75 + ts.length);
    fake.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46], 0);
    fake.set(ts, 75);
    const out = stripTsContainerPrefix(fake.buffer as ArrayBuffer);
    expect(out.byteLength).toBe(ts.length);
    expect(new Uint8Array(out)).toEqual(ts);
  });

  it('正常 TS（首字节 0x47）原样返回同一缓冲', () => {
    const ts = makeTsPackets(3);
    const buf = ts.buffer as ArrayBuffer;
    expect(stripTsContainerPrefix(buf)).toBe(buf);
  });

  it('不含 TS 同步特征的数据原样返回', () => {
    const img = new Uint8Array(500).fill(0x22);
    const buf = img.buffer as ArrayBuffer;
    expect(stripTsContainerPrefix(buf)).toBe(buf);
  });
});

describe('runDownloadJob · 慢速响应体不误杀', () => {
  it('分块间隔 30s、总时长 90s（超过旧 20s 整包超时）仍成功完成', async () => {
    stubCaches();
    vi.useFakeTimers();
    const segBuf = makeTsPackets(1);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        let sent = 0;
        const stream = new ReadableStream<Uint8Array>({
          async pull(controller) {
            await new Promise((r) => setTimeout(r, 30_000));
            if (sent < 3) {
              sent += 1;
              controller.enqueue(segBuf.slice());
            } else {
              controller.close();
            }
          },
        });
        return new Response(stream, { status: 200 });
      })
    );
    const written: number[] = [];
    const job = runDownloadJob(
      jobOptions({
        target: {
          kind: 'memory',
          write: async (d) => void written.push(d.byteLength),
          close: async () => {},
          abort: async () => {},
        },
      })
    );
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    await job;
    vi.useRealTimers();
    expect(written).toHaveLength(3);
    // 每片 3 块 × 188 字节
    expect(written.every((n) => n === 3 * 188)).toBe(true);
  });

  it('伪装 jpeg TS 分片：写出的是去头后的纯 TS 字节', async () => {
    stubCaches();
    const ts = makeTsPackets(2);
    const fake = new Uint8Array(75 + ts.length);
    fake.set(ts, 75);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
      return new Response(fake.slice(0).buffer, { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const written: Uint8Array[] = [];
    const progress: DownloadProgress[] = [];
    await runDownloadJob(
      jobOptions({
        onProgress: (p) => progress.push(p),
        target: {
          kind: 'memory',
          write: async (d) => void written.push(d.slice()),
          close: async () => {},
          abort: async () => {},
        },
      })
    );
    expect(written).toHaveLength(3);
    expect(written.every((c) => c.byteLength === ts.length && c[0] === 0x47)).toBe(true);
    expect(progress.at(-1)?.status).toBe('done');
  });
});

describe('分片主机故障切换（备用主机回退）', () => {
  const PL_HOST = 'https://b3.bdzybf22.com/videos/ep1/index.m3u8';
  const SEG_ABS = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-TARGETDURATION:6',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    '#EXTINF:4,',
    'https://tsb3.bdzybf22.com/videos/ep1/index0.jpeg',
    '#EXTINF:4,',
    'https://tsb3.bdzybf22.com/videos/ep1/index1.jpeg',
    '#EXT-X-ENDLIST',
  ].join('\n');

  it('segmentUrlCandidates：原地址 → 播放列表主机 → ts 前缀兄弟主机（去重、保留路径）', () => {
    const c = segmentUrlCandidates(
      'https://tsb3.bdzybf22.com/videos/ep1/index0.jpeg',
      'https://b3.bdzybf22.com/videos/ep1/index.m3u8'
    );
    expect(c[0]).toBe('https://tsb3.bdzybf22.com/videos/ep1/index0.jpeg');
    expect(c).toContain('https://b3.bdzybf22.com/videos/ep1/index0.jpeg');
    expect(new Set(c).size).toBe(c.length);
    // 反向：分片在 b3、播放列表在 tsb3 时也能推回 ts 兄弟主机
    expect(
      segmentUrlCandidates('https://b3.bdzybf22.com/v/e/index0.jpeg', 'https://tsb3.bdzybf22.com/v/e/index.m3u8')
    ).toContain('https://tsb3.bdzybf22.com/v/e/index0.jpeg');
    // 相对地址（如 /api/proxy 重写后）：不切换
    expect(segmentUrlCandidates('/api/proxy?url=x')).toEqual(['/api/proxy?url=x']);
    // 分片与播放列表同主机、主机名非「字母+数字」风格：只有一个候选，不误造地址
    expect(segmentUrlCandidates('https://cdn.example.com/s0.ts', 'https://cdn.example.com/index.m3u8')).toEqual([
      'https://cdn.example.com/s0.ts',
    ]);
  });

  it('分片主主机不可达时自动切到播放列表主机并完成整集', async () => {
    stubCaches();
    const seg = makeTsPackets(1);
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith('.m3u8')) return new Response(SEG_ABS, { status: 200 });
        if (url.startsWith('https://tsb3.')) throw new TypeError('Failed to fetch');
        return new Response(seg.slice(0).buffer, { status: 200 });
      })
    );
    vi.useFakeTimers();
    const job = runDownloadJob(jobOptions({ url: PL_HOST }));
    const assertion = expect(job).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
    vi.useRealTimers();
    expect(calls).toContain('https://b3.bdzybf22.com/videos/ep1/index0.jpeg');
    expect(calls).toContain('https://b3.bdzybf22.com/videos/ep1/index1.jpeg');
  });

  it('主地址 404 但备用主机有同一分片：先试备用主机，不误报源站缺失', async () => {
    stubCaches();
    const seg = makeTsPackets(1);
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith('.m3u8')) return new Response(SEG_ABS, { status: 200 });
        if (url.startsWith('https://tsb3.')) return new Response('', { status: 404 });
        return new Response(seg.slice(0).buffer, { status: 200 });
      })
    );
    vi.useFakeTimers();
    const job = runDownloadJob(jobOptions({ url: PL_HOST }));
    const assertion = expect(job).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
    vi.useRealTimers();
    expect(calls).toContain('https://b3.bdzybf22.com/videos/ep1/index0.jpeg');
  });
});

describe('runDownloadJob · 签名地址过期自愈', () => {
  it('分片 404 后自动重取播放列表，改用新地址续传完成', async () => {
    stubCaches();
    const mk = (p: string) =>
      [
        '#EXTM3U',
        '#EXT-X-VERSION:3',
        '#EXT-X-TARGETDURATION:6',
        '#EXT-X-PLAYLIST-TYPE:VOD',
        '#EXTINF:4,',
        `${p}0.ts`,
        '#EXTINF:4,',
        `${p}1.ts`,
        '#EXTINF:4,',
        `${p}2.ts`,
        '#EXT-X-ENDLIST',
      ].join('\n');
    const seg = makeTsPackets(1);
    const urls: string[] = [];
    let playlistHits = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        urls.push(u);
        if (u.endsWith('.m3u8')) {
          playlistHits += 1;
          // 前两次是「探测 + 正式解析」，第三次起才是看门狗触发的重取
          return new Response(playlistHits <= 2 ? mk('old') : mk('new'), { status: 200 });
        }
        if (u.includes('old')) return new Response('', { status: 404 });
        return new Response(seg.slice(0).buffer, { status: 200 });
      })
    );
    const written: number[] = [];
    const job = runDownloadJob(
      jobOptions({
        concurrency: 1,
        target: {
          kind: 'memory',
          write: async (d) => void written.push(d.byteLength),
          close: async () => {},
          abort: async () => {},
        },
      })
    );
    await expect(job).resolves.toBeUndefined();

    expect(playlistHits).toBeGreaterThanOrEqual(3);
    expect(written).toHaveLength(3);
    // 旧地址只撞一次，随后整集改用新签名地址
    expect(urls.filter((u) => u.includes('old0.ts'))).toHaveLength(1);
    expect(urls.filter((u) => u.includes('new0.ts'))).toHaveLength(1);
    expect(urls.filter((u) => u.includes('new2.ts'))).toHaveLength(1);
  });

  it('重取后分片数变了就保守放弃，不能用错位的列表续写', async () => {
    stubCaches();
    const mk = (p: string, n: number) => {
      const head = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:6'];
      for (let i = 0; i < n; i++) head.push('#EXTINF:4,', `${p}${i}.ts`);
      head.push('#EXT-X-ENDLIST');
      return head.join('\n');
    };
    let playlistHits = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.endsWith('.m3u8')) {
          playlistHits += 1;
          return new Response(playlistHits <= 2 ? mk('old', 3) : mk('new', 5), { status: 200 });
        }
        return new Response('', { status: 404 });
      })
    );
    await expect(runDownloadJob(jobOptions({ concurrency: 1 }))).rejects.toThrow('源站缺失');
    // 只重取一次就因分片数不一致放弃，不会反复刷新
    expect(playlistHits).toBe(3);
  });

  it('完全拿不到数据时主动判「下载停滞」，不再一直挂着下载中', async () => {
    stubCaches();
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.endsWith('.m3u8')) return new Response(PLAYLIST, { status: 200 });
        // 响应头正常但一个字节都不吐：正是线上那次「13% 卡 33 分钟」的形态
        return new Response(
          new ReadableStream<Uint8Array>({ pull: () => new Promise<void>(() => undefined) }),
          { status: 200 }
        );
      })
    );
    let err: Error | undefined;
    const job = runDownloadJob(jobOptions({ concurrency: 1, stallMs: 1000 })).catch(
      (e: unknown) => {
        err = e as Error;
      }
    );
    await vi.advanceTimersByTimeAsync(1500);
    await job;
    vi.useRealTimers();
    expect(err?.message).toContain('下载停滞');
  });

  it('用户主动暂停不算停滞', async () => {
    stubCaches();
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.endsWith('.m3u8')) return new Response(PLAYLIST, { status: 200 });
        return new Response(
          new ReadableStream<Uint8Array>({ pull: () => new Promise<void>(() => undefined) }),
          { status: 200 }
        );
      })
    );
    const pause = new PauseResumeController();
    pause.pause();
    let settled = 'pending';
    const job = runDownloadJob(jobOptions({ concurrency: 1, pause, stallMs: 1000 })).then(
      () => {
        settled = 'resolved';
      },
      (e: unknown) => {
        settled = `rejected:${(e as Error).message}`;
      }
    );
    await vi.advanceTimersByTimeAsync(4000);
    expect(settled).toBe('pending');
    pause.resume();
    vi.useRealTimers();
    // 恢复后不该带着一个已经误判的失败收尾；这里只断言没有误报停滞
    void job;
  });
});
