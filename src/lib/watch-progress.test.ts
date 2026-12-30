import { describe, expect, it } from 'vitest';
import { getWatchContinuation, offlineResumePosition } from './watch-progress';

describe('continue watching', () => {
  it('keeps the episode and saved timestamp for unfinished playback', () => {
    expect(getWatchContinuation({ episodeIndex: 1, totalEpisodes: 3, playbackPosition: 45, duration: 120 }))
      .toEqual({ index: 1, position: 45, percent: 38, nextEpisode: false });
  });

  it('opens the next episode without using the previous episode’s progress', () => {
    expect(getWatchContinuation({ episodeIndex: 0, totalEpisodes: 2, playbackPosition: 100, duration: 100 }))
      .toEqual({ index: 1, position: 0, percent: 0, nextEpisode: true });
  });

  it('omits completed movies and completed final episodes', () => {
    expect(getWatchContinuation({ episodeIndex: 0, totalEpisodes: 0, playbackPosition: 98, duration: 100 })).toBeNull();
    expect(getWatchContinuation({ episodeIndex: 2, totalEpisodes: 3, playbackPosition: 100, duration: 100 })).toBeNull();
  });
});

describe('offline playback', () => {
  it('replays a finished file from the beginning, including long files finished at 98%', () => {
    expect(offlineResumePosition({ position: 236, duration: 240, percent: 100 }, 240)).toBe(0);
    expect(offlineResumePosition({ position: 236, duration: 0, percent: 0 }, 240)).toBe(0);
  });

  it('resumes an unfinished file with either old seconds-only progress or current progress', () => {
    expect(offlineResumePosition({ position: 42, duration: 0, percent: 0 }, 240)).toBe(42);
    expect(offlineResumePosition({ position: 42, duration: 240, percent: 18 }, 240)).toBe(42);
  });
});
