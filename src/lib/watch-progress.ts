'use client';

/**
 * 观看进度百分比工具（在线播放 & 本机片库离线播放共用）。
 * - 统一把 position / duration 换算成 0..100 的整数百分比（>= 98% 视为 100% 已看完）；
 * - 离线已下载影片的进度以 JSON 保存到 localStorage（向下兼容旧版纯数字秒数），
 *   并在更新时派发 `libretv:offline-progress` 事件让首页「我的影库」与 `/downloads` 实时刷新进度条。
 */

export const OFFLINE_PROGRESS_EVENT = 'libretv:offline-progress';
const FILE_POS_PREFIX = 'libretv-file-pos-';

export interface OfflineFileProgress {
  position: number;
  duration: number;
  percent: number;
  updatedAt?: number;
}

/** 计算已观看百分比（0..100，>= 98% 记作 100%） */
export function calcWatchPercent(position: number, duration: number): number {
  if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0 || position <= 0) {
    return 0;
  }
  const raw = (position / duration) * 100;
  if (raw >= 98) return 100;
  return Math.max(0, Math.min(99, Math.round(raw)));
}

export function getWatchContinuation({
  episodeIndex, totalEpisodes, playbackPosition, duration,
}: {
  episodeIndex: number;
  totalEpisodes: number;
  playbackPosition: number;
  duration: number;
}): { index: number; position: number; percent: number; nextEpisode: boolean } | null {
  const percent = calcWatchPercent(playbackPosition, duration);
  const index = Number.isSafeInteger(episodeIndex) && episodeIndex >= 0 ? episodeIndex : 0;
  if (percent < 100) {
    const position = Number.isFinite(playbackPosition) ? Math.max(0, playbackPosition) : 0;
    return { index, position, percent, nextEpisode: false };
  }
  if (index + 1 >= totalEpisodes) return null;
  return { index: index + 1, position: 0, percent: 0, nextEpisode: true };
}

/** 读取某个离线已下载影片的观看进度（兼容旧版纯秒数格式） */
export function readOfflineFileProgress(id: string): OfflineFileProgress {
  if (typeof window === 'undefined' || !id) return { position: 0, duration: 0, percent: 0 };
  try {
    const raw = window.localStorage.getItem(FILE_POS_PREFIX + id);
    if (!raw) return { position: 0, duration: 0, percent: 0 };
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw) as Partial<OfflineFileProgress>;
      const position = Number(parsed.position) || 0;
      const duration = Number(parsed.duration) || 0;
      const percent = duration > 0 ? calcWatchPercent(position, duration) : Number(parsed.percent) || 0;
      return { position, duration, percent, updatedAt: parsed.updatedAt };
    }
    const pos = parseFloat(raw) || 0;
    return { position: pos, duration: 0, percent: 0 };
  } catch {
    return { position: 0, duration: 0, percent: 0 };
  }
}

export function offlineResumePosition(progress: OfflineFileProgress, duration: number): number {
  if (progress.percent >= 100 || calcWatchPercent(progress.position, duration) >= 100) return 0;
  return Number.isFinite(duration) && progress.position > 5 && progress.position < duration - 3
    ? progress.position
    : 0;
}

/** 写入离线影片的观看位置与总时长，并通知页面进度条更新 */
export function writeOfflineFileProgress(id: string, position: number, duration = 0): OfflineFileProgress {
  const safePos = Math.max(0, Math.floor(Number.isFinite(position) ? position : 0));
  const safeDur = Math.max(0, Math.floor(Number.isFinite(duration) ? duration : 0));
  const next: OfflineFileProgress = {
    position: safePos,
    duration: safeDur,
    percent: calcWatchPercent(safePos, safeDur),
    updatedAt: Date.now(),
  };
  if (typeof window !== 'undefined' && id) {
    try {
      window.localStorage.setItem(FILE_POS_PREFIX + id, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(OFFLINE_PROGRESS_EVENT, { detail: { id, progress: next } }));
    } catch {
      /* 隐私模式忽略 */
    }
  }
  return next;
}
