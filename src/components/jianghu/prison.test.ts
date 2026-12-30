import { describe, expect, it } from 'vitest';
import {
  PRISONERS,
  SHARD_RECIPES,
  canChallenge,
  craftFromShards,
  defaultPrison,
  normalizePrison,
  prisonChallengeBlock,
  prisonSummary,
  recordVictory,
  refreshDaily,
  todayKey,
} from './prison';

const DAY1 = new Date('2026-11-25T10:00:00+08:00').getTime();
const DAY2 = new Date('2026-11-26T10:00:00+08:00').getTime();

describe('天牢 · 每日刷新', () => {
  it('首次挑战可用，击败后当日不可再领', () => {
    let st = refreshDaily(defaultPrison(), DAY1);
    expect(canChallenge(st, 'p-l1-bandit')).toBe(true);
    const r = recordVictory(st, 'p-l1-bandit', DAY1);
    expect(r.granted).toBe(true);
    st = r.state;
    expect(canChallenge(st, 'p-l1-bandit')).toBe(false);
    const again = recordVictory(st, 'p-l1-bandit', DAY1);
    expect(again.granted).toBe(false);
    expect(again.state.shards['shard-wuhu']).toBe(1);
  });

  it('跨天刷新资格，但碎片永久保留', () => {
    let st = recordVictory(refreshDaily(defaultPrison(), DAY1), 'p-l1-bandit', DAY1).state;
    st = refreshDaily(st, DAY2);
    expect(canChallenge(st, 'p-l1-bandit')).toBe(true);
    expect(st.shards['shard-wuhu']).toBe(1);
  });

  it('时钟回拨不会刷新资格', () => {
    let st = recordVictory(refreshDaily(defaultPrison(), DAY2), 'p-l1-bandit', DAY2).state;
    const back = DAY1;
    st = refreshDaily(st, back);
    expect(canChallenge(st, 'p-l1-bandit')).toBe(false);
    expect(st.lastTime).toBeGreaterThanOrEqual(DAY2);
  });

  it('日键格式为 YYYY-MM-DD', () => {
    expect(todayKey(DAY1)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('天牢 · 碎片与合成', () => {
  it('碎片不足时不能合成且不消耗', () => {
    const st = { ...defaultPrison(), shards: { 'shard-wuhu': 2 } };
    const r = craftFromShards(st, 'shard-wuhu');
    expect(r.ok).toBe(false);
    expect(r.state.shards['shard-wuhu']).toBe(2);
  });

  it('碎片够时合成成功并扣除碎片', () => {
    const st = { ...defaultPrison(), shards: { 'shard-wuhu': 3 } };
    const r = craftFromShards(st, 'shard-wuhu');
    expect(r.ok).toBe(true);
    expect(r.state.shards['shard-wuhu']).toBe(0);
    expect(r.state.crafted).toContain('shard-wuhu');
  });

  it('已合成的秘籍不能重复合成', () => {
    const st = { ...defaultPrison(), shards: { 'shard-wuhu': 6 } };
    const first = craftFromShards(st, 'shard-wuhu');
    const second = craftFromShards(first.state, 'shard-wuhu');
    expect(second.ok).toBe(false);
    expect(second.message).toContain('已经合成过');
  });

  it('配方数量符合等级设计（普通3/中级5/高阶8）', () => {
    expect(SHARD_RECIPES.find((r) => r.key === 'shard-wuhu')?.need).toBe(3);
    expect(SHARD_RECIPES.find((r) => r.key === 'shard-dujing')?.need).toBe(5);
    expect(SHARD_RECIPES.find((r) => r.key === 'shard-xuanyin')?.need).toBe(8);
  });
});

describe('天牢 · 存档兜底与统计', () => {
  it('旧存档缺字段补默认值', () => {
    expect(normalizePrison(undefined)).toEqual(defaultPrison());
    const n = normalizePrison({ shards: { a: -3, b: 2.7 }, floor: 9, crafted: null as unknown as string[] });
    expect(n.shards.a).toBe(0);
    expect(n.shards.b).toBe(2);
    expect(n.floor).toBe(2);
    expect(n.crafted).toEqual([]);
  });

  it('统计返回当日完成数与总量', () => {
    let st = refreshDaily(defaultPrison(), DAY1);
    st = recordVictory(st, 'p-l1-bandit', DAY1).state;
    const sum = prisonSummary(st);
    expect(sum.doneToday).toBe(1);
    expect(sum.total).toBe(PRISONERS.length);
  });
});

describe('天牢 · 沉铁狱', () => {
  const gateIds = ['p-l3-fist', 'p-l3-sword'];
  const boss = PRISONERS.find((p) => p.id === 'p-l3-warden')!;
  const legacy = {
    shards: { 'shard-xuanyin': 1, 'shard-wujian': 1 },
    crafted: ['shard-sect'],
  };

  it('从旧档残页和已合成秘籍恢复二层胜绩，不能仅用旧层数解锁', () => {
    const restored = normalizePrison(legacy);
    expect(restored.floor).toBe(3);
    expect(prisonSummary(restored).secondFloorClears).toBe(3);
    expect(canChallenge(restored, gateIds[0])).toBe(true);
    expect(canChallenge(normalizePrison({ floor: 3 }), gateIds[0])).toBe(false);
    expect(recordVictory(defaultPrison(), gateIds[0], DAY1).granted).toBe(false);
  });

  it('二层胜绩可跨天累计，首次赢完三人后开放第三层', () => {
    let st = recordVictory(defaultPrison(), 'p-l2-xuanyin', DAY1).state;
    st = recordVictory(st, 'p-l2-sword', DAY2).state;
    expect(st.floor).toBe(2);
    const last = recordVictory(st, 'p-l2-elder', DAY2);
    expect(last.state.floor).toBe(3);
    expect(last.message).toContain('第三层');
  });

  it('守关胜绩跨日保留，Boss 首胜奖励只发一次，残页隔日可再获得', () => {
    let st = normalizePrison(legacy);
    expect(prisonChallengeBlock(st, boss, 16)).toBe('需先击败三层两名守关人');
    for (const id of gateIds) st = recordVictory(st, id, DAY1).state;
    expect(prisonChallengeBlock(st, boss, 15)).toBe('等级不足');
    expect(prisonChallengeBlock(st, boss, 16)).toBeNull();
    const first = recordVictory(st, boss.id, DAY1);
    expect(first.firstReward).toMatchObject({ items: ['沉铁令'], fragments: 60 });
    expect(recordVictory(first.state, boss.id, DAY1).granted).toBe(false);
    const next = recordVictory(first.state, boss.id, DAY2);
    expect(next.state.cleared).toContain(boss.id);
    expect(next.firstReward).toBeUndefined();
    expect(next.state.shards[boss.shard]).toBe(4);
    expect(craftFromShards(next.state, boss.shard).ok).toBe(true);
  });
});
