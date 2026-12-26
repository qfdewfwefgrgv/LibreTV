/**
 * 播放页「睡眠定时关闭」纯逻辑：
 * - 支持固定分钟倒计时（15 / 30 / 45 / 60 分钟）
 * - 支持「播完本集自动暂停」（episode 模式：本集结束时暂停并阻断自动连播）
 */

export type SleepTimerMode = 'off' | 'countdown' | 'end_of_episode';

export interface SleepTimerState {
  mode: SleepTimerMode;
  /** countdown 模式下的目标到期时间戳（epoch ms） */
  endsAt: number | null;
  /** 预设分钟数（用于 UI 高亮） */
  minutes: number;
}

export const SLEEP_TIMER_OFF: SleepTimerState = {
  mode: 'off',
  endsAt: null,
  minutes: 0,
};

export const SLEEP_PRESET_MINUTES = [15, 30, 45, 60] as const;

export function createCountdownTimer(minutes: number, now = Date.now()): SleepTimerState {
  const safeMin = Math.max(1, Math.min(240, Math.round(minutes)));
  return {
    mode: 'countdown',
    endsAt: now + safeMin * 60 * 1000,
    minutes: safeMin,
  };
}

export function createEndOfEpisodeTimer(): SleepTimerState {
  return {
    mode: 'end_of_episode',
    endsAt: null,
    minutes: 0,
  };
}

/** 计算倒计时剩余秒数；非 countdown 模式返回 0 */
export function getRemainingSleepSeconds(timer: SleepTimerState, now = Date.now()): number {
  if (timer.mode !== 'countdown' || !timer.endsAt) return 0;
  return Math.max(0, Math.ceil((timer.endsAt - now) / 1000));
}

/** 是否已到达触发时间 */
export function isSleepTimerExpired(timer: SleepTimerState, now = Date.now()): boolean {
  return timer.mode === 'countdown' && timer.endsAt !== null && now >= timer.endsAt;
}

/** 格式化倒计时徽章文本，如 29:45 或 本集后停 */
export function formatSleepBadge(timer: SleepTimerState, now = Date.now()): string {
  if (timer.mode === 'end_of_episode') return '本集后停';
  if (timer.mode === 'countdown' && timer.endsAt) {
    const sec = getRemainingSleepSeconds(timer, now);
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return '';
}

/** 支持的播放倍速档位（与 ArtPlayer 保持一致） */
export const PLAYBACK_RATE_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;

/** 按方向 stepping 调整播放倍速 */
export function stepPlaybackRate(current: number, dir: 1 | -1): number {
  let nearestIdx = 0;
  let minDiff = Infinity;
  PLAYBACK_RATE_STEPS.forEach((r, i) => {
    const d = Math.abs(r - current);
    if (d < minDiff) {
      minDiff = d;
      nearestIdx = i;
    }
  });
  const nextIdx = Math.max(0, Math.min(PLAYBACK_RATE_STEPS.length - 1, nearestIdx + dir));
  return PLAYBACK_RATE_STEPS[nextIdx];
}

export type PlayerActionEventDetail =
  | { type: 'screenshot' }
  | { type: 'pip' }
  | { type: 'pause'; reason?: string }
  | { type: 'toggle-help' };

export const PLAYER_ACTION_EVENT = 'libretv:player-action';

/** 跨组件向按需加载的 PlayerShell 派发轻量控制指令，避免静态引入播放器重依赖 */
export function dispatchPlayerAction(detail: PlayerActionEventDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<PlayerActionEventDetail>(PLAYER_ACTION_EVENT, { detail }));
}
