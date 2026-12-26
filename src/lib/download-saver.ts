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
  diskBacked?: boolean;
  prepare?(estimatedBytes: number): Promise<void>;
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
  if (/LibreTV/i.test(ua)) return true;
  if (/Android/i.test(ua) && /;\s*wv\)/.test(ua)) return true;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.Capacitor || w.cordova || w.Android || w.__TAURI__ || w.__TAURI_INTERNALS__);
}

export function detectSaveEnvironment(): SaveEnvironment {
  if (typeof navigator === 'undefined') return 'desktop';
  if (isAppWebView() || (typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone))) return 'app';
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

/** 入库函数签名（由调用方注入，避免本模块 import db 形成循环依赖） */
export type PersistFileFn = (entry: {
  id: string;
  title: string;
  filename: string;
  mime: string;
  bytes: number;
  createdAt: number;
  blob: Blob;
  /** 分片写入标记：整包 blob 为空，本体在分片表里 */
  chunked?: boolean;
  chunkCount?: number;
}) => Promise<void>;

/**
 * 大文件边下边写回调（由调用方注入 db 实现）。
 * 每攒够一片就 writeChunk 落盘，close 时只写一条元信息；
 * 全程 JS 内存里只有一个分片，2GB 影片也不会把标签页撑爆。
 */
export interface ChunkedPersist {
  fileId?: string;
  writeChunk: (fileId: string, index: number, blob: Blob) => Promise<void>;
  finishMeta: (entry: {
    id: string;
    title: string;
    filename: string;
    mime: string;
    bytes: number;
    createdAt: number;
    chunkCount: number;
  }) => Promise<void>;
  cleanup: (fileId: string) => Promise<void>;
  /** 写盘前查询可用空间；返回 false 表示空间不足，调用方抛错终止 */
  roomCheck?: (bytes: number) => Promise<boolean>;
}

/** 分片大小 8MB：内存占用可控，IndexedDB 事务数也不至于太多 */
const CHUNK_BYTES = 8 * 1024 * 1024;

/** 空间不足的专用错误类型，便于 UI 给出针对性提示 */
export class StorageSpaceError extends Error {
  constructor() {
    super('设备存储空间不足，无法保存该文件，请清理空间后重试');
    this.name = 'StorageSpaceError';
  }
}

/**
 * 片库镜像参数：浏览器下载完成后，把**同一份 Blob** 再写一份进 IndexedDB，
 * 使「/downloads 片库」能看到在手机/电脑浏览器里下载的影片。
 * - memoryTarget 本来就要把整片聚合成一个 Blob 才能触发 `<a download>`，
 *   所以镜像不增加内存峰值，只是多一次落库；
 * - maxBytes / roomCheck 是硬闸：体积超上限或配额不足时降级为「只交给浏览器」，
 *   绝不能让写库失败把已经下好的下载一起拖崩。
 */
export interface LibraryMirror {
  title: string;
  maxBytes: number;
  persist: PersistFileFn;
  /** 桌面端 FS Access 边写盘边分片镜像入库，避免桌面浏览器下载进不了「我的影库」 */
  chunked?: ChunkedPersist;
  /** 体积预判；返回 false 表示配额不足，跳过镜像 */
  roomCheck?: (bytes: number) => Promise<boolean>;
  /** 结果回报：ok=true 已入库；否则 msg 为跳过/失败原因，供 UI 提示 */
  onResult?: (ok: boolean, msg?: string) => void;
}

function mimeOf(filename: string): string {
  return /\.ts$/i.test(filename) ? 'video/mp2t' : 'video/mp4';
}

/** Uint8Array 视图 → 精确长度的 ArrayBuffer，避免 SharedArrayBuffer 类型报错与 byteOffset 越界 */
function toBlobPart(view: Uint8Array): ArrayBuffer {
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
}

/** 触发浏览器（系统）下载 */
function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** 把 Blob 镜像进片库；失败或跳过只回报原因，绝不抛出（不能拖累已完成的主下载） */
export async function mirrorToLibrary(blob: Blob, filename: string, mirror: LibraryMirror): Promise<void> {
  if (blob.size === 0) {
    mirror.onResult?.(false, '下载内容为空，未存入片库');
    return;
  }
  if (blob.size > mirror.maxBytes) {
    mirror.onResult?.(
      false,
      `体积 ${(blob.size / 1073741824).toFixed(2)}GB 超出片库上限，已仅交给浏览器下载`,
    );
    return;
  }
  if (mirror.roomCheck && !(await mirror.roomCheck(blob.size))) {
    mirror.onResult?.(false, '设备存储空间不足，已仅交给浏览器下载');
    return;
  }
  try {
    await mirror.persist({
      id: `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      title: mirror.title,
      filename,
      mime: mimeOf(filename),
      bytes: blob.size,
      createdAt: Date.now(),
      blob,
    });
    mirror.onResult?.(true);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    mirror.onResult?.(
      false,
      /QuotaExceeded|quota/i.test(msg) ? '设备存储空间不足，未能存入片库' : `存入片库失败：${msg}`,
    );
  }
}

function memoryTarget(
  filename: string,
  confirmOverBytes = 500 * 1024 * 1024,
  mirror?: LibraryMirror,
): SaveTarget {
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let done = false;
  const flush = async () => {
    if (done) return;
    done = true;
    const blob = new Blob(chunks.map(toBlobPart), { type: mimeOf(filename) });
    if (!blob.size) throw new Error('没有收到视频数据');
    chunks.length = 0;
    // 顺序要紧：先交给浏览器下载，再尝试镜像入库。
    // 反过来一旦写库抛错，用户会得到「下载完成」却一个文件都没有。
    triggerBrowserDownload(blob, filename);
    if (mirror) await mirrorToLibrary(blob, filename, mirror);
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
      await flush();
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
  persist: PersistFileFn,
  chunked?: ChunkedPersist,
): SaveTarget {
  const mime = mimeOf(filename);
  // 未传 chunked 时保留旧行为：整包聚合（兼容既有调用方与单测）
  if (!chunked) {
    const chunks: Uint8Array[] = [];
    let done = false;
    return {
      kind: 'app-library',
      async write(data) {
        if (done) return;
        chunks.push(data);
      },
      async close() {
        if (done) return;
        done = true;
        const blob = new Blob(chunks.map(toBlobPart), { type: mime });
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

  // —— 边下边写：每攒够 CHUNK_BYTES 就落一片，内存里只留一个分片 ——
  const fileId = chunked.fileId ?? `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let totalBytes = 0;
  let chunkCount = 0;
  let done = false;

  const flush = async () => {
    if (pendingBytes === 0) return;
    // new Blob 只做引用拷贝，Uint8Array 视图的 byteOffset/length 会被正确处理
    const blob = new Blob(pending.map(toBlobPart), { type: mime });
    if (chunked.roomCheck && !(await chunked.roomCheck(blob.size))) {
      throw new StorageSpaceError();
    }
    const index = chunkCount++;
    pending.length = 0;
    pendingBytes = 0;
    await chunked.writeChunk(fileId, index, blob);
  };

  return {
    kind: 'app-library',
    diskBacked: true,
    async prepare(bytes) {
      if (bytes > 0 && chunked.roomCheck && !(await chunked.roomCheck(bytes))) throw new StorageSpaceError();
    },
    async write(data) {
      if (done) return;
      totalBytes += data.byteLength;
      pending.push(data);
      pendingBytes += data.byteLength;
      if (pendingBytes < CHUNK_BYTES) return;
      try {
        await flush();
      } catch (err) {
        // 写盘失败（空间不足等）：标记终止并清掉已落盘的分片，
        // 否则调用方拿到错误后不会调 close()，半截文件会留在片库里
        done = true;
        pending.length = 0;
        pendingBytes = 0;
        await chunked.cleanup(fileId).catch(() => {});
        throw err;
      }
    },
    async close() {
      if (done) return;
      done = true;
      try {
        await flush();
        await chunked.finishMeta({
          id: fileId,
          title,
          filename,
          mime,
          bytes: totalBytes,
          createdAt: Date.now(),
          chunkCount,
        });
      } catch (err) {
        // 写入失败就清掉半成品分片，不让片库里留下打不开的条目
        await chunked.cleanup(fileId).catch(() => {});
        throw err;
      }
    },
    async abort() {
      if (done) return;
      done = true;
      pending.length = 0;
      pendingBytes = 0;
      await chunked.cleanup(fileId).catch(() => {});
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
    persistAppFile?: PersistFileFn;
    /** 大文件边下边写：App 端逐片落盘，避免整包进内存 */
    chunked?: ChunkedPersist;
    /** 浏览器下载镜像入库参数（手机/电脑端 memory 路径生效；App 端本就入库，忽略） */
    mirror?: LibraryMirror;
  },
): Promise<SaveTarget> {
  const env = detectSaveEnvironment();
  if (env === 'app') {
    if (!meta?.persistAppFile) throw new Error('应用内下载存储未初始化');
    return appLibraryTarget(filename, meta.title ?? filename, meta.persistAppFile, meta.chunked);
  }
  if (env === 'mobile') {
    if (estimatedBytes && estimatedBytes > 500 * 1024 * 1024) {
      if (!window.confirm('该视频体积较大，手机浏览器下载将占用较多内存。是否继续？')) {
        throw new UserCancelledError();
      }
    }
    return memoryTarget(filename, undefined, meta?.mirror);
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
      const mirror = meta?.mirror;
      const mirrorChunked = mirror?.chunked;
      const mirrorTarget =
        mirror && mirrorChunked
          ? appLibraryTarget(filename, mirror.title, mirror.persist, mirrorChunked)
          : undefined;
      let mirrorActive = Boolean(mirrorTarget);
      let mirrorBytes = 0;
      const disableMirror = async (reason?: string) => {
        if (!mirrorActive) return;
        mirrorActive = false;
        await mirrorTarget?.abort().catch(() => {});
        if (reason) mirror?.onResult?.(false, reason);
      };
      return {
        kind: 'fs',
        diskBacked: true,
        async prepare(bytes) {
          if (!mirrorActive || !mirror) return;
          if (bytes > 0 && bytes > mirror.maxBytes) {
            await disableMirror(`体积 ${(bytes / 1073741824).toFixed(2)}GB 超出片库上限，已仅保存到本地磁盘`);
            return;
          }
          try {
            await mirrorTarget?.prepare?.(bytes);
          } catch {
            await disableMirror('设备存储空间不足，已仅保存到本地磁盘');
          }
        },
        async write(data) {
          await writer.write(data);
          if (!mirrorActive || !mirror || !mirrorTarget) return;
          mirrorBytes += data.byteLength;
          if (mirrorBytes > mirror.maxBytes) {
            await disableMirror(`体积超出片库上限，已仅保存到本地磁盘`);
            return;
          }
          try {
            await mirrorTarget.write(data);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            await disableMirror(
              /QuotaExceeded|quota|空间不足/i.test(msg)
                ? '设备存储空间不足，已仅保存到本地磁盘'
                : '同步到片库失败，文件已保存到本地磁盘',
            );
          }
        },
        async close() {
          await writer.close();
          if (!mirrorActive || !mirror || !mirrorTarget) return;
          mirrorActive = false;
          try {
            await mirrorTarget.close();
            mirror.onResult?.(true);
          } catch {
            await mirrorTarget.abort().catch(() => {});
            mirror.onResult?.(false, '同步到片库失败，文件已保存到本地磁盘');
          }
        },
        async abort() {
          await disableMirror();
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
  return memoryTarget(filename, undefined, meta?.mirror);
}
