import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  attachmentDownloadUrl,
  detectSaveEnvironment,
  mirrorToLibrary,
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
