import { describe, expect, it } from 'vitest';
import {
  categoryFromText,
  rankRecommendedCategories,
  watchPercentWeight,
  type WatchSignalEntry,
} from './watch-cats';
import { calcWatchPercent } from './watch-progress';

describe('watch-progress & watch-cats percentage recommendations', () => {
  it('准确计算已观看百分比，接近结尾（>=98%）视为 100%', () => {
    expect(calcWatchPercent(0, 100)).toBe(0);
    expect(calcWatchPercent(30, 100)).toBe(30);
    expect(calcWatchPercent(51, 100)).toBe(51);
    expect(calcWatchPercent(98, 100)).toBe(100);
    expect(calcWatchPercent(120, 0)).toBe(0);
  });

  it('从片名和分类准确识别动漫、科幻、悬疑等细分类型', () => {
    expect(categoryFromText('动漫电影', '哪吒之魔童闹海')).toBe('anime');
    expect(categoryFromText('科幻片', '星际穿越')).toBe('scifi');
    expect(categoryFromText('剧情片', '流浪地球2')).toBe('scifi');
    expect(categoryFromText('悬疑片', '消失的她')).toBe('suspense');
    expect(categoryFromText('动作片', '疾速追杀')).toBe('action');
  });

  it('低于 30% 不触发推荐，达到 30% / 50% / 80% 按档位递增计权', () => {
    expect(watchPercentWeight(29)).toBe(0);
    expect(watchPercentWeight(30)).toBe(1);
    expect(watchPercentWeight(50)).toBe(2);
    expect(watchPercentWeight(85)).toBe(3);
  });

  it('先看动漫超 50% 推送动漫，后续看科幻超 30%/50% 动态切换优先推送科幻并保留动漫', () => {
    const t0 = 1_700_000_000_000;
    const onlySkipped: WatchSignalEntry[] = [
      { id: 'v0', title: '随便点开', category: 'horror', maxPercent: 12, lastWatchedAt: t0 },
    ];
    expect(rankRecommendedCategories(onlySkipped, t0)).toEqual([]);

    const watchedAnime: WatchSignalEntry[] = [
      ...onlySkipped,
      { id: 'v1', title: '哪吒之魔童闹海', category: 'anime', maxPercent: 56, lastWatchedAt: t0 + 1000 },
    ];
    const step1 = rankRecommendedCategories(watchedAnime, t0 + 2000);
    expect(step1[0]?.key).toBe('anime');
    expect(step1[0]?.triggerTitle).toBe('哪吒之魔童闹海');
    expect(step1[0]?.triggerPercent).toBe(56);

    // 后续观看科幻片超过 35%（或 55%），立刻优先推送科幻，同时保留动漫
    const watchedSciFi35: WatchSignalEntry[] = [
      ...watchedAnime,
      { id: 'v2', title: '星际穿越', category: 'scifi', maxPercent: 35, lastWatchedAt: t0 + 60_000 },
    ];
    const step2 = rankRecommendedCategories(watchedSciFi35, t0 + 61_000);
    expect(step2[0]?.key).toBe('scifi');
    expect(step2[0]?.triggerTitle).toBe('星际穿越');
    expect(step2[0]?.triggerPercent).toBe(35);
    expect(step2[1]?.key).toBe('anime');
  });
});
