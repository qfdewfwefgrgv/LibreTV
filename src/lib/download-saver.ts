/**
 * 下载文件的保存目标：
 * - Chromium（Edge/Chrome）：showSaveFilePicker 边下边写盘（FS Access API），
 *   必须在**用户手势内**调用（点击处理器的同步栈中）；
 * - 其余环境：内存聚合为 Blob 后触发浏览器下载（>500MB 时让用户确认）。
 *
 * 有意不做 StreamSaver（mitm.html + SW 中转）：云平台域名下 SW 注册受限，
 * 复杂度高、收益边际——大文件场景建议直接使用 FS Access 浏览器。
 */

import { isProxiedUri } from './m3u8';

export interface SaveTarget {
  /** 'fs' = 磁盘直写；'memory' = 内存聚合后交给浏览器下载；'app-library' = 存入应用「已下载文件」 */
  kind: 'fs' | 'memory' | 'app-library';
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

export function supportsFileSystemAccess(): boolean {
  return typeof window !== 'undefined' && 'showSaveFilePicker' in window;
}

export function detectSavingCapability(): 'fs-access' | 'memory' {
  return supportsFileSystemAccess() ? 'fs-access' : 'memory';
}

/** 下载保存环境：电脑 / 手机·平板浏览器 / LibreTV 应用（WebView） */
export type SaveEnvironment = 'desktop' | 'mobile' | 'app';

/**
 * 判断是否运行在 LibreTV 客户端（Android WebView）里，多重信号：
 * 1. 客户端在 UA 注入了 LibreTV 字样；
 * 2. 系统 WebView 的 UA 固定带 "; wv)"；
 * 3. 壳层注入的 JS 桥（Capacitor / Cordova / addJavascriptInterface 的 window.Android）。
 */
export function isAppWebView(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (!/Android/i.test(ua)) return false;
  if (/LibreTV/i.test(ua)) return true;
  if (/;\s*wv\)/.test(ua)) return true;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.Capacitor || w.cordova || w.Android);
}

export function detectSaveEnvironment(): SaveEnvironment {
  if (typeof navigator === 'undefined') return 'desktop';
  if (isAppWebView()) return 'app';
  // 有 FS Access（桌面 Chromium）→ 让用户选保存路径；
  // 手机/平板浏览器基本都没有该能力 → 走浏览器自带下载
  return supportsFileSystemAccess() ? 'desktop' : 'mobile';
}

/**
 * 浏览器原生下载地址：同源 /api/proxy?url=…&dl=1&name=…
 * 服务器对该响应加 Content-Disposition: attachment，于是下载由浏览器下载管理器
 * 接管——有系统级进度、能后台继续、断网可续传，且不占用页面内存。
 * 已是代理形态的地址会先还原真实目标，避免出现双层代理。
 */
export function attachmentDownloadUrl(targetUrl: string, filename: string): string {
  let inner = targetUrl;
  if (isProxiedUri(targetUrl)) {
    try {
      const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
      inner = new URL(targetUrl, base).searchParams.get('url') || targetUrl;
    } catch {
      /* 解析失败按原地址处理 */
    }
  }
  const base = typeof window !== 'undefined' ? window.location.origin : '';
  const u = new URL('/api/proxy', base || 'http://localhost');
  u.searchParams.set('url', inner);
  u.searchParams.set('dl', '1');
  u.searchParams.set('name', filename);
  return u.toString();
}

/**
 * 直链影片（mp4 / mkv 等非 HLS）在手机·平板浏览器上的下载方式：
 * 不再 fetch 进内存拼 Blob（iOS Safari 不认 `<a download>`，Android Chrome 对
 * 几百 MB 的 blob 会直接杀掉标签页），改为点击一个指向服务器 attachment 的
 * 隐藏链接，由浏览器下载条接管。
 */
export function handOffToBrowserDownload(targetUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = attachmentDownloadUrl(targetUrl, filename);
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export class UserCancelledError extends Error {
  constructor() {
    super('用户取消了保存');
  }
}

function memoryTarget(filename: string, confirmOverBytes = 500 * 1024 * 1024): SaveTarget {
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let done = false;
  const flush = () => {
    if (done) return;
    done = true;
    const blob = new Blob(chunks.map((c) => c.buffer as ArrayBuffer));
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };
  return {
    kind: 'memory',
    async write(data) {
      if (done) return;
      bytes += data.byteLength;
      if (bytes > confirmOverBytes && bytes - data.byteLength <= confirmOverBytes) {
        if (!window.confirm(`下载体积已超过 ${Math.round(confirmOverBytes / 1024 / 1024)}MB，继续将暂存在内存中，可能导致页面卡顿。是否继续？`)) {
          throw new Error('用户取消了下载（内存超限）');
        }
      }
      chunks.push(data);
    },
    async close() {
      flush();
    },
    async abort() {
      done = true;
      chunks.length = 0;
    },
  };
}

/**
 * 应用内保存目标：WebView 里 `<a download>` 不会触发系统下载，
 * 改为整包聚合后写入 IndexedDB「已下载文件」，由「我的 → 已下载文件」播放/导出。
 * 不在这里 import db（避免循环依赖），由调用方注入入库函数。
 */
export function appLibraryTarget(
  filename: string,
  title: string,
  persist: (entry: {
    id: string;
    title: string;
    filename: string;
    mime: string;
    bytes: number;
    createdAt: number;
    blob: Blob;
  }) => Promise<void>,
): SaveTarget {
  const chunks: Uint8Array[] = [];
  let done = false;
  const mime = /\.ts$/i.test(filename) ? 'video/mp2t' : 'video/mp4';
  return {
    kind: 'app-library',
    async write(data) {
      if (done) return;
      chunks.push(data);
    },
    async close() {
      if (done) return;
      done = true;
      const blob = new Blob(chunks.map((c) => c.buffer as ArrayBuffer), { type: mime });
      await persist({
        id: `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        title,
        filename,
        mime,
        bytes: blob.size,
        createdAt: Date.now(),
        blob,
      });
    },
    async abort() {
      done = true;
      chunks.length = 0;
    },
  };
}

/**
 * 选择保存目标并打开写入流，按运行环境分流：
 * - LibreTV 应用（WebView）：不弹任何选择器，完成时存入「已下载文件」；
 * - 手机/平板浏览器：不弹路径选择，完成时交给浏览器自带下载；
 * - 电脑浏览器（FS Access）：弹保存位置选择器，showSaveFilePicker 必须在
 *   用户手势内调用，因此本函数应在点击处理器里被 await（调用方负责）。
 * 用户取消文件选择器时抛出 UserCancelledError。
 */
export async function pickSaveTarget(
  filename: string,
  estimatedBytes?: number,
  meta?: {
    title?: string;
    persistAppFile?: Parameters<typeof appLibraryTarget>[2];
  },
): Promise<SaveTarget> {
  const env = detectSaveEnvironment();
  if (env === 'app') {
    if (!meta?.persistAppFile) throw new Error('应用内下载存储未初始化');
    return appLibraryTarget(filename, meta.title ?? filename, meta.persistAppFile);
  }
  if (env === 'mobile') {
    if (estimatedBytes && estimatedBytes > 500 * 1024 * 1024) {
      if (!window.confirm('该视频体积较大，手机浏览器下载将占用较多内存。是否继续？')) {
        throw new UserCancelledError();
      }
    }
    return memoryTarget(filename);
  }
  if (supportsFileSystemAccess()) {
    try {
      // Safari 会暴露 showSaveFilePicker 之外的旧实现；直接 try/catch 兜底
      const picker = (
        window as unknown as {
          showSaveFilePicker: (opts: {
            suggestedName: string;
          }) => Promise<{ createWritable: () => Promise<WritableStream> }>;
        }
      ).showSaveFilePicker;
      const handle = await picker({ suggestedName: filename });
      const writable = await handle.createWritable();
      const writer = writable.getWriter();
      return {
        kind: 'fs',
        async write(data) {
          await writer.write(data);
        },
        async close() {
          await writer.close();
        },
        async abort() {
          try {
            await writer.abort();
          } catch { /* 已关闭则忽略 */ }
        },
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new UserCancelledError();
      }
      // 文件选择失败（权限/环境）→ 落到内存聚合
    }
  }
  // 电脑端兜底：未选保存位置或选择失败 → 交给浏览器自带下载
  if (estimatedBytes && estimatedBytes > 500 * 1024 * 1024) {
    if (!window.confirm('该视频体积较大，将暂存在内存后交给浏览器下载，可能导致页面卡顿。是否继续？')) {
      throw new UserCancelledError();
    }
  }
  return memoryTarget(filename);
}
