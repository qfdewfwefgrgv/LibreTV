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
   * 存入片库：下载完成后写入当前账号的本机「我的影库」（IndexedDB），
   * 首页「我的影库」与 /downloads 可直接本地播放。默认开启。
   */
  libraryMirror: boolean;
  /**
   * 自选本地磁盘路径保存：关闭时（默认）所有端一律直接下载到「我的影库」，
   * 不弹出系统“另存为”路径选择窗口；开启后电脑端弹窗自选路径、手机端交给浏览器下载。
   */
  saveToDisk: boolean;
}

/** 镜像入库的单片体积上限：超过则只交给浏览器下载，避免撑爆配额 / 拖死标签页 */
export const MIRROR_MAX_BYTES = 1024 * 1024 * 1024;

export const DEFAULT_DOWNLOAD_SETTINGS: DownloadSettings = {
  proxy: false,
  libraryMirror: true,
  saveToDisk: false,
};

export function normalizeDownloadSettings(input: unknown): DownloadSettings {
  const raw = (input ?? {}) as Partial<DownloadSettings>;
  return {
    proxy: raw.proxy === true,
    libraryMirror: raw.libraryMirror !== false,
    saveToDisk: raw.saveToDisk === true,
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
