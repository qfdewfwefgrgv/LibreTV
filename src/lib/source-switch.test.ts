import { expect, it } from 'vitest';
import { findSwitchEpisode, pickSwitchTitle } from './source-switch';
import type { SearchResultItem } from './types';

const item = (name: string, year?: string): SearchResultItem => ({
  name, year, sourceKey: 'fixture', sourceName: 'Fixture', vodId: name,
});

it('picks matching known release rather than a sequel, recap, or remake', () => {
  const match = item('星光（1080p）', '2020');
  expect(pickSwitchTitle('星光', '2020', [
    item('星光2', '2020'), item('星光 解说', '2020'), item('星光', '2025'), item('星光'), match,
  ])).toEqual(match);
  expect(pickSwitchTitle('星光', '2020', [item('星光', '2025')])).toBeUndefined();
});

it('never substitutes the first or previous episode for an unavailable index', () => {
  expect(findSwitchEpisode({ episodes: ['a', '', 'c'] }, 1)).toBeUndefined();
  expect(findSwitchEpisode({ episodes: ['a', 'b'] }, 2)).toBeUndefined();
  expect(findSwitchEpisode({ episodes: ['a', 'b', 'c'] }, 2)).toEqual({ index: 2, url: 'c' });
  const reversed = { episodes: ['c', 'b', 'a'], episodeLabels: ['EP03', '02', '第1话'] };
  expect(findSwitchEpisode(reversed, 2, '第3集')).toEqual({ index: 0, url: 'c' });
  expect(findSwitchEpisode(reversed, 1, '第5集')).toBeUndefined();
});
