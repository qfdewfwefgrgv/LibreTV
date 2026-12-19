/**
 * 下载相关设置的本地存储。
 *
 * 与视频缓存设置（video-cache.ts）分开放：两者语义与生命周期无关，
 * 共用一个 key 会让「清空视频缓存」之类的操作意外重置下载偏好。
 */

const SETTINGS_KEY = 'libretv-download-settings';

export interface DownloadSettings {
  /**
   * 经服务器中转下载：m3u8 与分片全部经 /api/proxy 转发，用于直连被 CORS /
   * 防盗链 / 混合内容拦下的源。开启后整集流量都会经过服务器，
   * 带宽成本由部署者承担，因此默认关闭、由用户显式开启。
   */
  proxy: boolean;
  /**
   * 存入片库：浏览器下载完成后，把同一份 Blob 再写一份进 IndexedDB，
   * 使其出现在「/downloads 片库」里可直接回看。
   * 代价是同一部影片在本机存两份（系统下载目录 + 片库），
   * 因此提供开关，且受 MIRROR_MAX_BYTES 与存储配额双重限制。
   */
  libraryMirror: boolean;
}

/** 镜像入库的单片体积上限：超过则只交给浏览器下载，避免撑爆配额 / 拖死标签页 */
export const MIRROR_MAX_BYTES = 1024 * 1024 * 1024;

export const DEFAULT_DOWNLOAD_SETTINGS: DownloadSettings = { proxy: false, libraryMirror: true };

export function normalizeDownloadSettings(input: unknown): DownloadSettings {
  const raw = (input ?? {}) as Partial<DownloadSettings>;
  return {
    proxy: raw.proxy === true,
    // 旧配置（如 {"proxy":true}）没有该字段：按默认「开启」处理，
    // 不能用 `=== true`，否则老用户升级后镜像入库会被静默关掉
    libraryMirror: raw.libraryMirror === undefined ? true : raw.libraryMirror === true,
  };
}

export function loadDownloadSettings(): DownloadSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return normalizeDownloadSettings(raw ? JSON.parse(raw) : undefined);
  } catch {
    return { ...DEFAULT_DOWNLOAD_SETTINGS };
  }
}

export function saveDownloadSettings(next: Partial<DownloadSettings>): DownloadSettings {
  const merged = normalizeDownloadSettings({ ...loadDownloadSettings(), ...next });
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
  } catch {
    /* 隐私模式等场景忽略 */
  }
  return merged;
}
