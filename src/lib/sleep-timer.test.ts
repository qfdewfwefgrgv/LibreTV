import { describe, expect, it } from 'vitest';
import {
  SLEEP_TIMER_OFF,
  createCountdownTimer,
  createEndOfEpisodeTimer,
  formatSleepBadge,
  getRemainingSleepSeconds,
  isSleepTimerExpired,
  stepPlaybackRate,
} from './sleep-timer';

describe('sleep-timer', () => {
  it('创建倒计时并准确计算剩余秒数与格式化徽章', () => {
    const now = 1_700_000_000_000;
    const t = createCountdownTimer(15, now);
    expect(t.mode).toBe('countdown');
    expect(getRemainingSleepSeconds(t, now)).toBe(900);
    expect(getRemainingSleepSeconds(t, now + 65_000)).toBe(835);
    expect(formatSleepBadge(t, now + 65_000)).toBe('13:55');
    expect(isSleepTimerExpired(t, now + 899_000)).toBe(false);
    expect(isSleepTimerExpired(t, now + 900_000)).toBe(true);
  });

  it('本集播完后自动停止模式文案与到期判断', () => {
    const t = createEndOfEpisodeTimer();
    expect(formatSleepBadge(t)).toBe('本集后停');
    expect(getRemainingSleepSeconds(t)).toBe(0);
    expect(isSleepTimerExpired(t)).toBe(false);
    expect(formatSleepBadge(SLEEP_TIMER_OFF)).toBe('');
  });

  it('倍速步进按预设档位上下切换并限幅', () => {
    expect(stepPlaybackRate(1, 1)).toBe(1.25);
    expect(stepPlaybackRate(1, -1)).toBe(0.75);
    expect(stepPlaybackRate(0.5, -1)).toBe(0.5);
    expect(stepPlaybackRate(3, 1)).toBe(3);
  });
});
