import { expect, it } from 'vitest';
import { NODES, normalizeStoryProgress, originEpilogue, storyCheckpointExperience, visitStoryNode } from './story';
import { storyDefeatHealth, storyText } from './story-types';

it('三种出身都能继续至第六章，分支和战斗终点存在，受限选项可绕行', () => {
  const origins = ['o-noble', 'o-orphan', 'o-escort'];
  const allReached = new Set<string>();

  for (const origin of origins) {
    const queue = [origin];
    const reached = new Set<string>();
    for (const id of queue) {
      if (reached.has(id)) continue;
      const node = NODES[id];
      expect(node, id).toBeDefined();
      expect(node.id).toBe(id);
      reached.add(id);
      allReached.add(id);

      if (!node.ending) {
        expect(node.text.length, id).toBeGreaterThan(0);
        expect(node.choices.some(({ requiresFlag, requiresItems }) => !requiresFlag && !requiresItems?.length), id).toBe(true);
      }
      for (const { next, combat } of node.choices) {
        queue.push(next);
        if (combat) queue.push(combat.win, combat.lose);
      }
    }
    for (const ending of ['f-end-ferry', 'end-hermit', 'end-demon', 'end-death', 'end-lord', 'end-judge']) {
      expect(reached.has(ending), `${origin} → ${ending}`).toBe(true);
    }
    expect(new Set([...reached].map((id) => NODES[id].chapter))).toEqual(new Set([1, 2, 3, 4, 5, 6]));
  }
  expect(allReached).toEqual(new Set(Object.keys(NODES)));
});

it('主线历练首次抵达发放，读旧档及重访不会重复领奖', () => {
  const old = normalizeStoryProgress(null, 'b01');
  expect(storyCheckpointExperience(old, 'b01')).toBe(0);
  expect(storyCheckpointExperience(old, 'b08')).toBeGreaterThan(0);
  const visited = visitStoryNode(old, 'b08');
  expect(storyCheckpointExperience(visited, 'b08')).toBe(0);
  expect(visitStoryNode(visited, 'b08')).toBe(visited);
  expect(visitStoryNode(visited, 'constructor')).toBe(visited);
});

it('前章选择才会触发对应回声，三种出身有各自的收卷', () => {
  expect(NODES.a05.choices[0].remembers).toBe('su-trust');
  expect(NODES.f03.choices[2].requiresFlag).toBe('su-trust');
  expect(storyText(NODES.f07, [])).toBe(NODES.f07.text);
  expect(storyText(NODES.f07, ['shared-names'])).toContain('各门姓名');
  expect(storyText(NODES.d08, ['spared-yin'])).toContain('撤掉两处截人的哨口');
  const closures = ['noble', 'orphan', 'escort'].map((origin) => originEpilogue(origin, 'ferry'));
  expect(new Set(closures).size).toBe(3);
  expect(closures.every(Boolean)).toBe(true);
});

it('主线败北结算伤势，认输时不会回血', () => {
  expect(storyDefeatHealth(110, 0, 120, 28)).toBe(82);
  expect(storyDefeatHealth(25, 0, 120, 28)).toBe(1);
  expect(storyDefeatHealth(100, 8, 120, 28)).toBe(8);
  expect(storyDefeatHealth(100, 8, 120)).toBe(8);
});
