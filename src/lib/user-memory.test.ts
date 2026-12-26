import { describe, expect, it } from 'vitest';
import {
  filterMemories,
  mergeMemoryEvent,
  summarizeUserMemory,
  type MemoryEvent,
} from './user-memory';

describe('user-memory', () => {
  it('deduplicates same-id events, keeps highest percent, and respects count cooldown', () => {
    const t0 = 1_700_000_000_000;
    let list: MemoryEvent[] = [];
    list = mergeMemoryEvent(list, {
      id: 'watch:baidu:100',
      kind: 'watch',
      title: '哪吒之魔童闹海',
      detail: '第 1 集 · 已看 35%',
      tag: '动漫',
      percent: 35,
      at: t0,
    });
    expect(list).toHaveLength(1);
    expect(list[0].count).toBe(1);

    // 1 分钟内再次汇报进度：更新百分比但不重复增加游玩/观看次数
    list = mergeMemoryEvent(list, {
      id: 'watch:baidu:100',
      kind: 'watch',
      title: '哪吒之魔童闹海',
      detail: '第 1 集 · 已看 72%',
      percent: 72,
      at: t0 + 60_000,
    });
    expect(list).toHaveLength(1);
    expect(list[0].count).toBe(1);
    expect(list[0].percent).toBe(72);

    // 10 分钟后再看：次数递增且保留最高百分比
    list = mergeMemoryEvent(list, {
      id: 'watch:baidu:100',
      kind: 'watch',
      title: '哪吒之魔童闹海',
      percent: 20,
      at: t0 + 10 * 60_000,
    });
    expect(list[0].count).toBe(2);
    expect(list[0].percent).toBe(72);
  });

  it('filters by kind and keyword and produces rich summary & AI prompt', () => {
    const now = 1_700_000_000_000;
    let list: MemoryEvent[] = [];
    list = mergeMemoryEvent(list, {
      id: 'watch:s1:1',
      kind: 'watch',
      title: '葬送的芙莉莲',
      tag: '动漫',
      percent: 85,
      at: now,
    });
    list = mergeMemoryEvent(list, {
      id: 'game:carrot',
      kind: 'game',
      title: '保卫萝卜',
      detail: '沙漠 15 波',
      at: now - 5_000,
    });
    list = mergeMemoryEvent(list, {
      id: 'game:carrot',
      kind: 'game',
      title: '保卫萝卜',
      at: now + 500_000,
    });
    list = mergeMemoryEvent(list, {
      id: 'search:哪吒2',
      kind: 'search',
      title: '哪吒2',
      at: now - 10_000,
    });

    expect(filterMemories(list, { kind: 'game' })).toHaveLength(1);
    expect(filterMemories(list, { query: '芙莉莲' })).toHaveLength(1);

    const summary = summarizeUserMemory(list);
    expect(summary.total).toBe(3);
    expect(summary.counts.watch).toBe(1);
    expect(summary.counts.game).toBe(1);
    expect(summary.topGame?.title).toBe('保卫萝卜');
    expect(summary.topGenres[0]).toEqual({ label: '动漫', count: 1 });
    expect(summary.summaryText).toContain('保卫萝卜');
    expect(summary.aiPromptText).toContain('葬送的芙莉莲');
  });
});
