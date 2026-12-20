/**
 * 下载文件的保存目标：
 * - Chromium（Edge/Chrome）：showSaveFilePicker 边下边写盘（FS Access API），
 *   必须在**用户手势内**调用（点击处理器的同步栈中）；
 * - LibreTV App：以 8 MiB 块写入 IndexedDB，完成后出现在本机片库；
 * - 其余环境：内存聚合为 Blob 后触发浏览器下载（>500MB 时让用户确认）。
 *
 * 有意不做 StreamSaver（mitm.html + SW 中转）：云平台域名下 SW 注册受限，
 * 复杂度高、收益边际——大文件场景建议直接使用 FS Access 浏览器。
 */

export interface SaveTarget {
  /** 'fs' = 磁盘直写；'memory' = 内存聚合；'app-library' = 保存到应用本地片库 */
  kind: 'fs' | 'memory' | 'app-library';
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

export type SaveEnvironment = 'desktop' | 'mobile' | 'app';

export function supportsFileSystemAccess(): boolean {
  return typeof window !== 'undefined' && 'showSaveFilePicker' in window;
}

export function isAppWebView(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const w = window as unknown as Record<string, unknown>;
  if (/LibreTV/i.test(ua) || w.Capacitor || w.cordova) return true;
  return /Android/i.test(ua) && (/;\s*wv\)/i.test(ua) || Boolean(w.Android));
}

export function detectSaveEnvironment(): SaveEnvironment {
  if (typeof navigator === 'undefined') return 'desktop';
  if (isAppWebView()) return 'app';
  return supportsFileSystemAccess() ? 'desktop' : 'mobile';
}

export function detectSavingCapability(): 'fs-access' | 'memory' {
  return supportsFileSystemAccess() ? 'fs-access' : 'memory';
}

export class UserCancelledError extends Error {
  constructor() {
    super('用户取消了保存');
  }
}

export interface ChunkedPersist {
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
  roomCheck?: (bytes: number) => Promise<boolean>;
}

const APP_CHUNK_BYTES = 8 * 1024 * 1024;

function toBlobPart(view: Uint8Array): ArrayBuffer {
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
}

export class StorageSpaceError extends Error {
  constructor() {
    super('设备存储空间不足，请清理空间后重试');
    this.name = 'StorageSpaceError';
  }
}

export function appLibraryTarget(filename: string, title: string, persist: ChunkedPersist): SaveTarget {
  const fileId = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const extension = filename.split('.').pop()?.toLowerCase();
  const mime =
    extension === 'ts'
      ? 'video/mp2t'
      : extension === 'mkv'
        ? 'video/x-matroska'
        : extension === 'webm'
          ? 'video/webm'
          : extension === 'mov'
            ? 'video/quicktime'
            : extension === 'avi'
              ? 'video/x-msvideo'
              : extension === 'flv'
                ? 'video/x-flv'
                : extension === 'mpg' || extension === 'mpeg'
                  ? 'video/mpeg'
                  : 'video/mp4';
  const pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let bytes = 0;
  let chunkCount = 0;
  let closed = false;
  let aborted = false;

  const flush = async () => {
    if (pendingBytes === 0) return;
    const blob = new Blob(pending.map(toBlobPart), { type: mime });
    if (persist.roomCheck && !(await persist.roomCheck(blob.size))) throw new StorageSpaceError();
    await persist.writeChunk(fileId, chunkCount, blob);
    chunkCount += 1;
    pending.length = 0;
    pendingBytes = 0;
  };

  const cleanup = async () => {
    aborted = true;
    pending.length = 0;
    pendingBytes = 0;
    await persist.cleanup(fileId);
  };

  return {
    kind: 'app-library',
    async write(data) {
      if (closed || aborted) return;
      let offset = 0;
      bytes += data.byteLength;
      while (offset < data.byteLength) {
        const take = Math.min(APP_CHUNK_BYTES - pendingBytes, data.byteLength - offset);
        pending.push(data.subarray(offset, offset + take));
        pendingBytes += take;
        offset += take;
        if (pendingBytes === APP_CHUNK_BYTES) {
          try {
            await flush();
          } catch (err) {
            await cleanup();
            throw err;
          }
        }
      }
    },
    async close() {
      if (closed || aborted) return;
      try {
        await flush();
        await persist.finishMeta({
          id: fileId,
          title,
          filename,
          mime,
          bytes,
          createdAt: Date.now(),
          chunkCount,
        });
        closed = true;
      } catch (err) {
        await cleanup();
        throw err;
      }
    },
    async abort() {
      if (closed || aborted) return;
      await cleanup();
    },
  };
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
 * 选择保存目标并打开写入流。showSaveFilePicker 必须在用户手势内调用，
 * 因此本函数应在点击处理器里被 await（调用方负责）。
 * 用户取消文件选择器时抛出 UserCancelledError。
 */
export async function pickSaveTarget(
  filename: string,
  estimatedBytes?: number,
  appTarget?: { title: string; persist: ChunkedPersist }
): Promise<SaveTarget> {
  if (detectSaveEnvironment() === 'app') {
    if (!appTarget) throw new Error('应用内片库尚未初始化');
    return appLibraryTarget(filename, appTarget.title, appTarget.persist);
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
  if (estimatedBytes && estimatedBytes > 500 * 1024 * 1024) {
    if (!window.confirm('该视频体积较大（未提供磁盘直写能力的环境），将暂存在内存中，可能导致页面卡顿。是否继续？')) {
      throw new UserCancelledError();
    }
  }
  return memoryTarget(filename);
}
