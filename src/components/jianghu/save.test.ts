import { describe, expect, it } from 'vitest';
import { parseJianghuSave } from '@/components/jianghu';

const hero = {
  origin: '世家遗孤', school: 'jian', level: 3, exp: 23,
  hp: 78, maxHp: 121, qi: 38, wit: 52, chivalry: 34, silver: 120, items: ['青铜剑'],
};

const save = { v: 1, nodeId: 'e01', playerName: '测试侠客', hero };

describe('沧澜风云志存档', () => {
  it('反复读档保持已包含经脉与酒量加成的气血上限', () => {
    const raw = { ...save, hero: { ...hero, meridians: ['renmai'], capacity: 1 } };
    const loaded = parseJianghuSave(JSON.stringify(raw));
    expect(loaded?.hero).toMatchObject({ maxHp: 121, hp: 78, meridians: ['renmai'], capacity: 1 });
    expect(parseJianghuSave(JSON.stringify(loaded))).toEqual(loaded);
  });

  it('兼容旧档并保留第五章与城内采集进度', () => {
    const loaded = parseJianghuSave(JSON.stringify({ ...save, collectedSpots: ['sp-c1'] }));
    expect(loaded).toMatchObject({
      nodeId: 'e01', collectedSpots: ['sp-c1'], avatarKey: 'jian',
      story: { flags: [], visited: ['e01'] },
      hero: { items: ['青铜剑'], lifeSkills: { herb: { level: 1, exp: 0 } } },
    });
  });

  it('保存剧情选择并清理重复或无效的行录节点', () => {
    const story = {
      flags: ['su-trust', 'unknown', 'shared-names', 'su-trust'],
      visited: ['o-escort', 'a03', 'a03', 'constructor', 7, 'f01'],
    };
    const loaded = parseJianghuSave(JSON.stringify({ ...save, nodeId: 'f03', story }));
    expect(loaded?.story).toEqual({
      flags: ['su-trust', 'shared-names'],
      visited: ['o-escort', 'a03', 'f01', 'f03'],
    });
    expect(parseJianghuSave(JSON.stringify(loaded))).toEqual(loaded);
  });

  it('照夜渡落脚点和委托战绩可以跟随存档恢复', () => {
    const ferry = { 'night-lantern': { wins: 1, latestWin: 1_800_000_000_000 } };
    const loaded = parseJianghuSave(JSON.stringify({ ...save, nodeId: 'f07', ferry, furthestChapter: 5 }));
    expect(loaded).toMatchObject({ nodeId: 'f07', furthestChapter: 6, ferry });
    expect(parseJianghuSave(JSON.stringify(loaded))).toEqual(loaded);
  });

  it('拒绝无效剧情、未知武学和无法返回主线的档案', () => {
    for (const nodeId of ['missing', 'constructor', 'end-death']) {
      expect(parseJianghuSave(JSON.stringify({ ...save, nodeId }))).toBeNull();
    }
    expect(parseJianghuSave(JSON.stringify({ ...save, hero: { ...hero, school: 'invalid' } }))).toBeNull();
    expect(parseJianghuSave(JSON.stringify({ ...save, hero: {} }))).toBeNull();
  });
});
