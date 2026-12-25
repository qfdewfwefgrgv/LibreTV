import { supportsNativeClientUpdater } from './client-release';

export function downloadPercent(received: number, total: number): number {
  if (!Number.isFinite(received) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((received / total) * 100)));
}

function formatBytes(bytes: number): string {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function formatDownloadProgress(received: number, total: number): string {
  if (total > 0) return `${downloadPercent(received, total)}% · ${formatBytes(received)} / ${formatBytes(total)}`;
  return `已下载 ${formatBytes(received)}`;
}

export interface ClientDownloadProgress {
  received: number;
  total: number;
  percent: number;
  text: string;
}

export interface ClientDownloadResult {
  mode: 'native' | 'native-permission' | 'external' | 'browser';
  installerPath?: string;
}

interface AndroidUpdaterBridge {
  isAvailable?: () => boolean;
  startUpdate?: (url: string, filename: string, expectedSha256: string) => boolean;
  openLastInstaller?: () => string;
}

interface TauriLikeWindow extends Window {
  LibreTVAndroidUpdater?: AndroidUpdaterBridge;
  __TAURI__?: {
    opener?: { openUrl?: (url: string) => Promise<void> };
    core?: { invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T> };
    event?: {
      listen?: <T = unknown>(
        event: string,
        handler: (ev: { payload: T }) => void
      ) => Promise<() => void>;
    };
  };
  __TAURI_INTERNALS__?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function requireClientSha256(value: string | undefined): string {
  const hash = String(value || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('安装包缺少校验值，已停止安装');
  return hash;
}

export function absoluteClientDownloadUrl(path: string, origin: string): string {
  return new URL(path, origin).href;
}

export function shouldOpenInstallerExternally(inClient: boolean): boolean {
  return inClient;
}

function getWindow(): TauriLikeWindow | undefined {
  return typeof window === 'undefined' ? undefined : (window as TauriLikeWindow);
}

function invokeTauri<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const w = getWindow();
  if (w?.__TAURI__?.core?.invoke) return w.__TAURI__.core.invoke<T>(cmd, args);
  if (w?.__TAURI_INTERNALS__?.invoke) return w.__TAURI_INTERNALS__.invoke<T>(cmd, args);
  return Promise.reject(new Error('Tauri IPC 不可用'));
}

function inNativeClient(): boolean {
  const w = getWindow();
  if (!w) return false;
  return Boolean(
    w.LibreTVAndroidUpdater ||
      w.__TAURI__ ||
      w.__TAURI_INTERNALS__ ||
      /LibreTV\/\d/i.test(navigator.userAgent || '')
  );
}

function hasAndroidNativeUpdater(): boolean {
  const w = getWindow();
  try {
    return Boolean(w?.LibreTVAndroidUpdater?.startUpdate && w.LibreTVAndroidUpdater.isAvailable?.());
  } catch {
    return false;
  }
}

function hasDesktopNativeUpdater(): boolean {
  const w = getWindow();
  if (!w) return false;
  if (/Android/i.test(navigator.userAgent || '')) return false;
  const hasIpc = Boolean(w.__TAURI__?.core?.invoke || w.__TAURI_INTERNALS__?.invoke);
  return hasIpc && supportsNativeClientUpdater(navigator.userAgent || '');
}

async function openInstallerExternally(url: string): Promise<boolean> {
  const w = getWindow();
  try {
    if (w?.__TAURI__?.opener?.openUrl) {
      await w.__TAURI__.opener.openUrl(url);
      return true;
    }
    if (w?.__TAURI__?.core?.invoke) {
      await w.__TAURI__.core.invoke('plugin:opener|open_url', { url });
      return true;
    }
    if (w?.__TAURI_INTERNALS__?.invoke) {
      await w.__TAURI_INTERNALS__.invoke('plugin:opener|open_url', { url });
      return true;
    }
  } catch {
    /* 旧客户端打不开系统浏览器时，退回页面内下载 */
  }
  return false;
}

/** Android 0.1.3+：原生流式下载到缓存目录 -> SHA256 校验 -> FileProvider 拉起系统安装 */
function runAndroidNativeUpdate(
  absoluteUrl: string,
  filename: string,
  expectedSha256: string,
  onProgress: (progress: ClientDownloadProgress) => void
): Promise<ClientDownloadResult> {
  return new Promise((resolve, reject) => {
    const w = getWindow();
    const bridge = w?.LibreTVAndroidUpdater;
    if (!w || !bridge?.startUpdate) {
      reject(new Error('原生更新桥接不可用'));
      return;
    }

    const cleanup = () => w.removeEventListener('libretv:native-update', onEvent as EventListener);
    const onEvent = (ev: CustomEvent<{
      type?: string;
      received?: number;
      total?: number;
      percent?: number;
      path?: string;
      message?: string;
    }>) => {
      const detail = ev.detail || {};
      if (detail.type === 'progress') {
        const received = Number(detail.received || 0);
        const total = Number(detail.total || 0);
        const percent = total > 0 ? downloadPercent(received, total) : Number(detail.percent || 0);
        onProgress({
          received,
          total,
          percent,
          text: formatDownloadProgress(received, total),
        });
        return;
      }
      if (detail.type === 'ready') {
        cleanup();
        resolve({ mode: 'native', installerPath: detail.path });
        return;
      }
      if (detail.type === 'permission_required') {
        cleanup();
        resolve({ mode: 'native-permission', installerPath: detail.path });
        return;
      }
      if (detail.type === 'error') {
        cleanup();
        reject(new Error(detail.message || '下载更新失败，请稍后重试'));
      }
    };

    w.addEventListener('libretv:native-update', onEvent as EventListener);
    const started = bridge.startUpdate(absoluteUrl, filename, expectedSha256);
    if (!started) {
      cleanup();
      reject(new Error('已有更新任务在进行中，请稍候'));
    }
  });
}

/** Windows 0.1.3+：Tauri 原生流式下载到临时目录 -> SHA256 校验 -> 直接启动安装程序 */
async function runDesktopNativeUpdate(
  absoluteUrl: string,
  filename: string,
  expectedSha256: string,
  onProgress: (progress: ClientDownloadProgress) => void
): Promise<ClientDownloadResult> {
  const w = getWindow();
  let unlisten: (() => void) | undefined;
  try {
    if (w?.__TAURI__?.event?.listen) {
      unlisten = await w.__TAURI__.event.listen<{
        received?: number;
        total?: number;
        percent?: number;
      }>('client-update-progress', (ev) => {
        const p = ev.payload || {};
        const received = Number(p.received || 0);
        const total = Number(p.total || 0);
        const percent = total > 0 ? downloadPercent(received, total) : Number(p.percent || 0);
        onProgress({
          received,
          total,
          percent,
          text: formatDownloadProgress(received, total),
        });
      });
    }
    const installerPath = await invokeTauri<string>('install_client_update', {
      url: absoluteUrl,
      filename,
      expectedSha256,
    });
    return { mode: 'native', installerPath };
  } finally {
    if (unlisten) unlisten();
  }
}

/** 重新打开刚下载好的本地安装包（0.1.3+ 无需重新下载）；旧版退回外部下载链接 */
export async function reopenDownloadedInstaller(
  installerPath?: string,
  fallbackUrl?: string
): Promise<'opened' | 'permission_required' | 'fallback'> {
  const w = getWindow();
  if (hasAndroidNativeUpdater() && w?.LibreTVAndroidUpdater?.openLastInstaller) {
    const res = w.LibreTVAndroidUpdater.openLastInstaller();
    if (res === 'ready') return 'opened';
    if (res === 'permission_required') return 'permission_required';
  }
  if (installerPath && hasDesktopNativeUpdater()) {
    try {
      await invokeTauri('open_downloaded_installer', { path: installerPath });
      return 'opened';
    } catch {
      /* 文件被清理时退回下载链接 */
    }
  }
  if (fallbackUrl && w) {
    const absolute = absoluteClientDownloadUrl(fallbackUrl, w.location.origin);
    const opened = await openInstallerExternally(absolute);
    if (!opened) w.open(absolute, '_blank');
  }
  return 'fallback';
}

export function downloadClientFile(
  url: string,
  filename: string,
  onProgress: (progress: ClientDownloadProgress) => void,
  expectedSha256?: string
): Promise<ClientDownloadResult> {
  let expected = '';
  try {
    expected = requireClientSha256(expectedSha256);
  } catch (err) {
    return Promise.reject(err instanceof Error ? err : new Error('安装包缺少校验值，已停止安装'));
  }

  const w = getWindow();
  const origin = w?.location?.origin || 'https://www.dianying.online';
  const absolute = absoluteClientDownloadUrl(url, origin);

  // 1. Android 0.1.3+：应用内直接下载并拉起系统 APK 安装器（不跳浏览器）
  if (hasAndroidNativeUpdater()) {
    return runAndroidNativeUpdate(absolute, filename, expected, onProgress);
  }

  // 2. Windows 0.1.3+：应用内直接下载并启动安装包（不跳浏览器）
  if (hasDesktopNativeUpdater()) {
    return runDesktopNativeUpdate(absolute, filename, expected, onProgress);
  }

  // 3. 旧版客户端（<= 0.1.2）：不再先把 18MB 读进内存再扔掉重下，直接交由系统下载一次即可
  if (shouldOpenInstallerExternally(inNativeClient())) {
    return openInstallerExternally(absolute).then((opened) => {
      if (opened) {
        onProgress({
          received: 1,
          total: 1,
          percent: 100,
          text: '已交由系统下载安装包',
        });
        return { mode: 'external' as const };
      }
      return downloadInBrowser(url, filename, expected, onProgress);
    });
  }

  // 4. 普通浏览器：XHR 显示进度 -> SHA-256 校验 -> 保存文件
  return downloadInBrowser(url, filename, expected, onProgress);
}

function downloadInBrowser(
  url: string,
  filename: string,
  expected: string,
  onProgress: (progress: ClientDownloadProgress) => void
): Promise<ClientDownloadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url);
    xhr.responseType = 'blob';
    xhr.onprogress = (event) => {
      const received = event.loaded || 0;
      const total = event.lengthComputable ? event.total : 0;
      onProgress({
        received,
        total,
        percent: downloadPercent(received, total),
        text: formatDownloadProgress(received, total),
      });
    };
    xhr.onerror = () => reject(new Error('下载失败，请检查网络后重试'));
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error('安装包暂时不可用'));
        return;
      }
      const blob = xhr.response as Blob;
      void sha256Hex(blob)
        .then((actual) => {
          if (actual !== expected) {
            reject(new Error('安装包校验失败，已停止安装'));
            return;
          }
          try {
            const href = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = href;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(href), 30_000);
          } catch {
            window.location.assign(url);
          }
          onProgress({
            received: blob.size,
            total: blob.size,
            percent: 100,
            text: formatDownloadProgress(blob.size, blob.size),
          });
          resolve({ mode: 'browser' });
        })
        .catch(() => reject(new Error('安装包校验失败，已停止安装')));
    };
    xhr.send();
  });
}
