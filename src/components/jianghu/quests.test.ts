import { describe, expect, it } from 'vitest';
import { advanceQuestStep, QUEST_CHAINS, questItems, questStep, type QuestProgress } from './quests-ext';
import { STORY_QUESTS } from './quests-story';

const quests = [...QUEST_CHAINS, ...STORY_QUESTS];

describe('悬赏任务与生活技能', () => {
  it('每个战斗步骤都有可开战的对手与难度', () => {
    const fights = quests.filter((quest) => quest.steps?.some((step) => step.action === 'fight'));
    expect(fights.map((quest) => quest.id)).toEqual(['q-ember-scout', 'q-shandao', 'q-lostinner', 'q-coldiron']);
    expect(fights.every((quest) => quest.enemy && (quest.difficulty ?? 0) > 0)).toBe(true);
  });

  it('锻造和采矿按顺序推进，炼丹和采药不替代对应动作', () => {
    const first: QuestProgress = {};
    expect(advanceQuestStep(first, 'q-smithwish', 'gather', quests).progress).toBe(first);
    const mined = advanceQuestStep(first, 'q-smithwish', 'mine', quests).progress;
    expect(mined['q-smithwish'].step).toBe(1);
    expect(advanceQuestStep(mined, 'q-smithwish', 'brew', quests).progress).toBe(mined);
    const forged = advanceQuestStep(mined, 'q-smithwish', 'forge', quests).progress;
    expect(questStep(quests.find(({ id }) => id === 'q-smithwish')!, forged)?.action).toBe('deliver');
  });

  it('交付优先选择耗材并避开身上装备', () => {
    expect(questItems({ names: ['藏宝图碎片', '无名琴谱'], count: 1 }, ['无名琴谱', '藏宝图碎片']))
      .toEqual(['藏宝图碎片']);
    expect(questItems({ names: ['青冥剑', '青云戒'], count: 1 }, ['青冥剑', '青云戒'], ['青冥剑']))
      .toEqual(['青云戒']);
    expect(questItems({ names: ['青冥剑'], count: 1 }, ['青冥剑'], ['青冥剑'])).toBeNull();
    expect(questItems({ names: ['草药'], count: 2 }, ['草药', '草药'])).toEqual(['草药', '草药']);
  });
});
