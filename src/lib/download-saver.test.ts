import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appLibraryTarget,
  attachmentDownloadUrl,
  detectSaveEnvironment,
  mirrorToLibrary,
  StorageSpaceError,
  type ChunkedPersist,
  type LibraryMirror,
  type PersistFileFn,
} from './download-saver';

/**
 * 手机端下载的核心不变式：不再把整集塞进页面内存拼 Blob，
 * 而是生成一个指向同源 /api/proxy?dl=1 的地址，由服务器加
 * Content-Disposition: attachment，交给浏览器原生下载管理器（有系统进度）。
 */
function stubWindow(origin: string, extra: Record<string, unknown> = {}) {
  vi.stubGlobal('window', { location: { origin }, ...extra });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('attachmentDownloadUrl', () => {
  it('直链地址：拼出 /api/proxy?url=…&dl=1&name=…', () => {
    stubWindow('https://dianying.online');
    const out = attachmentDownloadUrl('https://cdn.example.com/a/b/movie.mp4', '大侦探.mp4');
    const u = new URL(out);
    expect(u.origin).toBe('https://dianying.online');
    expect(u.pathname).toBe('/api/proxy');
    expect(u.searchParams.get('dl')).toBe('1');
    expect(u.searchParams.get('url')).toBe('https://cdn.example.com/a/b/movie.mp4');
    expect(u.searchParams.get('name')).toBe('大侦探.mp4');
  });

  it('已是代理形态：先还原真实目标，避免套两层代理', () => {
    stubWindow('https://dianying.online');
    const nested = `/api/proxy?url=${encodeURIComponent('https://cdn.example.com/x.mp4')}`;
    const u = new URL(attachmentDownloadUrl(nested, 'x.mp4'));
    expect(u.searchParams.get('url')).toBe('https://cdn.example.com/x.mp4');
    expect(u.searchParams.get('dl')).toBe('1');
  });

  it('中文与空格文件名可被服务端原样解出', () => {
    stubWindow('https://dianying.online');
    const name = '第 1 集 · 决战.mp4';
    const raw = attachmentDownloadUrl('https://c.com/v.mp4', name);
    expect(raw).not.toContain(name); // 必须经百分号编码
    expect(new URL(raw).searchParams.get('name')).toBe(name);
  });

  it('无 window（SSR / 老环境）时退化为相对同源地址而非抛错', () => {
    const out = attachmentDownloadUrl('https://c.com/v.mp4', 'v.mp4');
    expect(out).toContain('/api/proxy');
    expect(out).toContain('dl=1');
  });
});

describe('detectSaveEnvironment', () => {
  it('安卓浏览器（无 FS Access）判为 mobile —— 走浏览器原生下载', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (Linux; Android 13; SM-G9910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Mobile Safari/537.36',
    });
    stubWindow('https://dianying.online');
    expect(detectSaveEnvironment()).toBe('mobile');
  });

  it('LibreTV 客户端 WebView 判为 app —— 存入应用「已下载文件」', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (Linux; Android 13; SM-G9910) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/122 Mobile Safari/537.36 LibreTV/1.0',
    });
    stubWindow('https://dianying.online');
    expect(detectSaveEnvironment()).toBe('app');
  });

  it('桌面 Chromium（有 showSaveFilePicker）判为 desktop —— 仍让用户选保存路径', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36',
    });
    stubWindow('https://dianying.online', { showSaveFilePicker: () => undefined });
    expect(detectSaveEnvironment()).toBe('desktop');
  });

  it('Windows LibreTV 客户端也判为 app，下载后进入片库', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 LibreTV/0.1.2',
    });
    stubWindow('https://dianying.online', { showSaveFilePicker: () => undefined });
    expect(detectSaveEnvironment()).toBe('app');
  });
});

describe('mirrorToLibrary（浏览器下载镜像进片库）', () => {
  const blob = new Blob([new Uint8Array(10)], { type: 'video/mp4' });
  const base = (patch: Partial<LibraryMirror> = {}): LibraryMirror => ({
    title: '哪吒之魔童闹海',
    maxBytes: 1024,
    persist: vi.fn(async (_entry: Parameters<PersistFileFn>[0]) => undefined),
    ...patch,
  });

  it('正常入库：把同一份 Blob 交给 persist，并回报 ok', async () => {
    const onResult = vi.fn();
    const persist = vi.fn(async (_entry: Parameters<PersistFileFn>[0]) => undefined);
    await mirrorToLibrary(blob, '哪吒.mp4', base({ persist, onResult }));
    expect(persist).toHaveBeenCalledTimes(1);
    const entry = persist.mock.calls[0][0] as unknown as { title: string; blob: Blob; bytes: number };
    expect(entry.title).toBe('哪吒之魔童闹海');
    expect(entry.blob).toBe(blob);
    expect(entry.bytes).toBe(10);
    expect(onResult).toHaveBeenCalledWith(true);
  });

  it('超过体积上限：不写库，只回报原因', async () => {
    const onResult = vi.fn();
    const persist = vi.fn(async (_entry: Parameters<PersistFileFn>[0]) => undefined);
    await mirrorToLibrary(blob, 'x.mp4', base({ persist, maxBytes: 5, onResult }));
    expect(persist).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith(false, expect.stringContaining('超出片库上限'));
  });

  it('配额预判不足：不写库', async () => {
    const onResult = vi.fn();
    const persist = vi.fn(async (_entry: Parameters<PersistFileFn>[0]) => undefined);
    await mirrorToLibrary(blob, 'x.mp4', base({ persist, roomCheck: async () => false, onResult }));
    expect(persist).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith(false, expect.stringContaining('存储空间不足'));
  });

  it('写库抛配额错误：不向外抛，回报原因（主下载不受影响）', async () => {
    const onResult = vi.fn();
    const persist = vi.fn(async () => {
      throw new Error('QuotaExceededError');
    });
    await expect(mirrorToLibrary(blob, 'x.mp4', base({ persist, onResult }))).resolves.toBeUndefined();
    expect(onResult).toHaveBeenCalledWith(false, expect.stringContaining('存储空间不足'));
  });
});

describe('appLibraryTarget 大文件边下边写', () => {
  function harness(roomOk = true) {
    const chunks: Array<{ fileId: string; index: number; blob: Blob }> = [];
    const metas: Array<{ id: string; bytes: number; chunkCount: number }> = [];
    const cleaned: string[] = [];
    const chunked: ChunkedPersist = {
      writeChunk: vi.fn(async (fileId, index, blob) => {
        chunks.push({ fileId, index, blob });
      }),
      finishMeta: vi.fn(async (meta) => {
        metas.push(meta);
      }),
      cleanup: vi.fn(async (fileId) => {
        cleaned.push(fileId);
      }),
      roomCheck: vi.fn(async () => roomOk),
    };
    return { chunks, metas, cleaned, chunked };
  }

  it('每片独立落盘，close 只写一次元信息，bytes/chunkCount 正确', async () => {
    const { chunks, metas, chunked } = harness();
    const target = appLibraryTarget('movie.mp4', '电影', vi.fn(async () => {}), chunked);
    const part = new Uint8Array(3).fill(1);
    // 每片 3 字节；内部阈值 8MB，用超大单块模拟跨阈值写入
    await target.write(part);
    await target.write(new Uint8Array(9 * 1024 * 1024).fill(2));
    await target.write(new Uint8Array(1024).fill(3));
    await target.close();

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i));
    expect(chunks.every((c) => c.blob.size > 0)).toBe(true);
    expect(metas).toHaveLength(1);
    expect(metas[0].bytes).toBe(3 + 9 * 1024 * 1024 + 1024);
    expect(metas[0].chunkCount).toBe(chunks.length);
    expect(metas[0].id).toBe(chunks[0].fileId);
  });

  it('close 时 flush 余数并写元信息（小文件也至少一片）', async () => {
    const { chunks, metas, chunked } = harness();
    const target = appLibraryTarget('small.mp4', '短片', vi.fn(async () => {}), chunked);
    await target.write(new Uint8Array(7).fill(9));
    await target.close();
    expect(chunks).toHaveLength(1);
    expect(chunks[0].blob.size).toBe(7);
    expect(metas[0].chunkCount).toBe(1);
  });

  it('空间不足时立即抛 StorageSpaceError 并清理已落盘分片', async () => {
    const { cleaned, chunked } = harness(false);
    const target = appLibraryTarget('big.mp4', '大片', vi.fn(async () => {}), chunked);
    await expect(target.write(new Uint8Array(9 * 1024 * 1024).fill(1))).rejects.toBeInstanceOf(StorageSpaceError);
    expect(cleaned).toHaveLength(1);
  });

  it('abort 清理已写分片且不写元信息', async () => {
    const { chunks, metas, cleaned, chunked } = harness();
    const target = appLibraryTarget('x.mp4', 'x', vi.fn(async () => {}), chunked);
    await target.write(new Uint8Array(9 * 1024 * 1024).fill(1));
    await target.abort();
    expect(chunks.length).toBeGreaterThan(0);
    expect(metas).toHaveLength(0);
    expect(cleaned).toHaveLength(1);
  });

  it('未传 chunked 时走旧整包路径（向后兼容）', async () => {
    const persist = vi.fn(async (_entry: Parameters<PersistFileFn>[0]) => {});
    const target = appLibraryTarget('legacy.mp4', '旧片', persist);
    await target.write(new Uint8Array(5).fill(1));
    await target.close();
    expect(persist).toHaveBeenCalledTimes(1);
    const entry = persist.mock.calls[0][0] as unknown as { bytes: number; chunked?: boolean };
    expect(entry.bytes).toBe(5);
    expect(entry.chunked).toBeUndefined();
  });
});
