import { describe, expect, it } from 'vitest';
import {
  clampSkipSeconds,
  resolveStartPositionWithIntroSkip,
  shouldTriggerOutroSkip,
  watchSkipSeriesKey,
} from './watch-skip';

describe('watch-skip', () => {
  it('builds series key and clamps skip seconds cleanly', () => {
    expect(watchSkipSeriesKey('heimuer', '12345')).toBe('heimuer:12345');
    expect(watchSkipSeriesKey('', '12345')).toBe('');
    expect(clampSkipSeconds(-5)).toBe(0);
    expect(clampSkipSeconds(92.6)).toBe(93);
    expect(clampSkipSeconds(9999)).toBe(600);
  });

  it('prefers resume when saved position is past intro, otherwise skips intro safely', () => {
    expect(
      resolveStartPositionWithIntroSkip({ savedPosition: 0, introSkipSec: 90, duration: 1400 })
    ).toEqual({ position: 90, reason: 'intro_skip' });

    expect(
      resolveStartPositionWithIntroSkip({ savedPosition: 320, introSkipSec: 90, duration: 1400 })
    ).toEqual({ position: 320, reason: 'resume' });

    expect(
      resolveStartPositionWithIntroSkip({ savedPosition: 25, introSkipSec: 90, duration: 1400 })
    ).toEqual({ position: 90, reason: 'intro_skip' });

    // 短片总时长不足片头+30秒时不强跳
    expect(
      resolveStartPositionWithIntroSkip({ savedPosition: 0, introSkipSec: 90, duration: 100 })
    ).toEqual({ position: 0, reason: 'start' });
  });

  it('triggers outro skip only when autoplayNext + next episode exist and near end', () => {
    expect(
      shouldTriggerOutroSkip({
        currentTime: 1320,
        duration: 1400,
        outroSkipSec: 85,
        autoplayNext: true,
        hasNextEpisode: true,
      })
    ).toBe(true);

    expect(
      shouldTriggerOutroSkip({
        currentTime: 1200,
        duration: 1400,
        outroSkipSec: 85,
        autoplayNext: true,
        hasNextEpisode: true,
      })
    ).toBe(false);

    expect(
      shouldTriggerOutroSkip({
        currentTime: 1320,
        duration: 1400,
        outroSkipSec: 85,
        autoplayNext: false,
        hasNextEpisode: true,
      })
    ).toBe(false);

    expect(
      shouldTriggerOutroSkip({
        currentTime: 1320,
        duration: 1400,
        outroSkipSec: 85,
        autoplayNext: true,
        hasNextEpisode: false,
      })
    ).toBe(false);
  });
});
