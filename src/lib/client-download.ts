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

export function downloadClientFile(
  url: string,
  filename: string,
  onProgress: (progress: ClientDownloadProgress) => void
): Promise<void> {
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
      resolve();
    };
    xhr.send();
  });
}
