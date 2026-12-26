import { describe, expect, it } from 'vitest';
import { getWatchContinuation } from './watch-progress';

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
