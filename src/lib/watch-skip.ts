/**
 * 剧集「跳过片头 / 片尾」与「倍速记忆」存储（本地 localStorage，可同步至账号云端）。
 *
 * - 按剧集维度 `${sourceKey}:${vodId}` 记忆 `introSec`（片头秒数）和 `outroSec`（片尾秒数）；
 * - 最多保留 200 部最近设置过的剧集，避免膨胀；
 * - 倍速记忆全局保存（0.5x ~ 2.5x），换集或重进自动恢复，长按 3x 临时倍速不会污染记忆。
 */

export interface WatchSkipPref {
  introSec: number;
  outroSec: number;
  updatedAt: number;
}

export const WATCH_SKIP_STORAGE_KEY = 'libretv:watch-skip:v1';
export const PLAYBACK_RATE_STORAGE_KEY = 'libretv:playback-rate:v1';
export const WATCH_SKIP_CHANGED_EVENT = 'libretv:watch-skip-changed';

const MAX_SERIES = 200;
const MAX_SKIP_SEC = 600; // 单次片头/片尾上限 10 分钟

export function watchSkipSeriesKey(sourceKey: string, vodId: string): string {
  const s = (sourceKey || '').trim();
  const v = (vodId || '').trim();
  return s && v ? `${s}:${v}` : '';
}

export function clampSkipSeconds(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(MAX_SKIP_SEC, Math.max(0, Math.round(value)));
}

export function readAllSkipPrefs(): Record<string, WatchSkipPref> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(WATCH_SKIP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, WatchSkipPref> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (!val || typeof val !== 'object') continue;
      const item = val as Partial<WatchSkipPref>;
      const introSec = clampSkipSeconds(Number(item.introSec ?? 0));
      const outroSec = clampSkipSeconds(Number(item.outroSec ?? 0));
      if (introSec === 0 && outroSec === 0) continue;
      out[key] = {
        introSec,
        outroSec,
        updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function readSkipPref(seriesKey: string): WatchSkipPref {
  if (!seriesKey) return { introSec: 0, outroSec: 0, updatedAt: 0 };
  const all = readAllSkipPrefs();
  return all[seriesKey] ?? { introSec: 0, outroSec: 0, updatedAt: 0 };
}

export function saveSkipPref(seriesKey: string, introSec: number, outroSec: number): WatchSkipPref {
  const cleanIntro = clampSkipSeconds(introSec);
  const cleanOutro = clampSkipSeconds(outroSec);
  const entry: WatchSkipPref = {
    introSec: cleanIntro,
    outroSec: cleanOutro,
    updatedAt: Date.now(),
  };
  if (typeof window === 'undefined' || !seriesKey) return entry;
  const all = readAllSkipPrefs();
  if (cleanIntro === 0 && cleanOutro === 0) {
    delete all[seriesKey];
  } else {
    all[seriesKey] = entry;
  }
  const entries = Object.entries(all)
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
    .slice(0, MAX_SERIES);
  try {
    window.localStorage.setItem(WATCH_SKIP_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
    window.dispatchEvent(new CustomEvent(WATCH_SKIP_CHANGED_EVENT));
  } catch {
    /* ignore */
  }
  return entry;
}

/**
 * 判断起播时是否应自动跳过片头：
 * - 已有进度（savedPos > introSec）时优先走断点续播，不回退到片头；
 * - 影片总时长必须至少比片头多 30 秒，防止短片/预告片直接跳完。
 */
export function resolveStartPositionWithIntroSkip(input: {
  savedPosition: number;
  introSkipSec: number;
  duration: number;
}): { position: number; reason: 'resume' | 'intro_skip' | 'start' } {
  const { savedPosition, introSkipSec, duration } = input;
  if (!Number.isFinite(duration) || duration <= 0) {
    return { position: 0, reason: 'start' };
  }
  const safeSaved = Number.isFinite(savedPosition) && savedPosition > 10 && savedPosition < duration - 2
    ? savedPosition
    : 0;
  const safeIntro = clampSkipSeconds(introSkipSec);
  if (safeSaved > 0 && safeSaved >= safeIntro) {
    return { position: safeSaved, reason: 'resume' };
  }
  if (safeIntro > 0 && duration > safeIntro + 30) {
    return { position: safeIntro, reason: 'intro_skip' };
  }
  if (safeSaved > 0) {
    return { position: safeSaved, reason: 'resume' };
  }
  return { position: 0, reason: 'start' };
}

/**
 * 判断当前是否进入应自动跳片尾切下一集的区间：
 * - 需要开启自动连播且存在下一集；
 * - 总时长需比片尾至少多 60 秒，且当前已播放超过总时长的 50%。
 */
export function shouldTriggerOutroSkip(input: {
  currentTime: number;
  duration: number;
  outroSkipSec: number;
  autoplayNext: boolean;
  hasNextEpisode: boolean;
}): boolean {
  const { currentTime, duration, outroSkipSec, autoplayNext, hasNextEpisode } = input;
  if (!autoplayNext || !hasNextEpisode) return false;
  const safeOutro = clampSkipSeconds(outroSkipSec);
  if (safeOutro <= 0) return false;
  if (!Number.isFinite(duration) || !Number.isFinite(currentTime)) return false;
  if (duration <= safeOutro + 60) return false;
  if (currentTime < duration * 0.5) return false;
  return duration - currentTime <= safeOutro;
}

export function readSavedPlaybackRate(): number {
  if (typeof window === 'undefined') return 1;
  try {
    const raw = Number(window.localStorage.getItem(PLAYBACK_RATE_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= 0.5 && raw <= 2.5) return raw;
  } catch {
    /* ignore */
  }
  return 1;
}

export function savePlaybackRate(rate: number): void {
  if (typeof window === 'undefined') return;
  if (!Number.isFinite(rate) || rate < 0.5 || rate > 2.5) return;
  try {
    window.localStorage.setItem(PLAYBACK_RATE_STORAGE_KEY, String(rate));
  } catch {
    /* ignore */
  }
}
