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

function inNativeClient(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as Window & { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown };
  return Boolean(w.__TAURI__ || w.__TAURI_INTERNALS__ || /LibreTV\/\d/i.test(navigator.userAgent || ''));
}

async function openInstallerExternally(url: string): Promise<boolean> {
  const w = window as Window & {
    __TAURI__?: {
      opener?: { openUrl?: (url: string) => Promise<void> };
      core?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
    };
    __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  };
  try {
    if (w.__TAURI__?.opener?.openUrl) {
      await w.__TAURI__.opener.openUrl(url);
      return true;
    }
    if (w.__TAURI__?.core?.invoke) {
      await w.__TAURI__.core.invoke('plugin:opener|open_url', { url });
      return true;
    }
    if (w.__TAURI_INTERNALS__?.invoke) {
      await w.__TAURI_INTERNALS__.invoke('plugin:opener|open_url', { url });
      return true;
    }
  } catch {
    /* 旧客户端打不开系统浏览器时，退回页面内下载 */
  }
  return false;
}

export function downloadClientFile(
  url: string,
  filename: string,
  onProgress: (progress: ClientDownloadProgress) => void,
  expectedSha256?: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    let expected = '';
    try {
      expected = requireClientSha256(expectedSha256);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('安装包缺少校验值，已停止安装'));
      return;
    }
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
          finishDownload(blob);
        })
        .catch(() => reject(new Error('安装包校验失败，已停止安装')));
    };
    const finishDownload = (blob: Blob) => {
      const absolute = absoluteClientDownloadUrl(url, window.location.origin);
      const saveInPage = () => {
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
      };
      const done = () => {
        onProgress({
          received: blob.size,
          total: blob.size,
          percent: 100,
          text: formatDownloadProgress(blob.size, blob.size),
        });
        resolve();
      };
      if (shouldOpenInstallerExternally(inNativeClient())) {
        void openInstallerExternally(absolute).then((opened) => {
          if (!opened) saveInPage();
          done();
        });
        return;
      }
      saveInPage();
      done();
    };
    xhr.send();
  });
}
