import { expect, it } from 'vitest';
import { CHAPTER5_NODES } from './story-ch5';
import { CHAPTER6_EPILOGUES, CHAPTER6_NODES, CHAPTER6_SCENES, FERRY_LEDGER, FERRY_TESTIMONY } from './story-ch6';
import { missingStoryItems } from './story-types';

it('从第五章两个节点都可接续照夜渡，各分支和战斗胜败走向有效', () => {
  for (const entry of ['e07', 'e08']) {
    expect(CHAPTER5_NODES[entry].choices.some(({ next }) => next === 'f01')).toBe(true);
  }
  const reached = new Set<string>();
  const follow = (id: string) => {
    if (reached.has(id)) return;
    const node = CHAPTER6_NODES[id];
    expect(node, id).toBeDefined();
    expect(node.chapter).toBe(6);
    expect(CHAPTER6_SCENES[id]).toBeTruthy();
    reached.add(id);
    for (const choice of node.choices) {
      follow(choice.next);
      if (choice.combat) {
        follow(choice.combat.win);
        follow(choice.combat.lose);
      }
    }
  };
  follow('f01');
  expect(reached.size).toBe(Object.keys(CHAPTER6_NODES).length);
  expect(CHAPTER6_EPILOGUES.every((id) => !CHAPTER6_NODES[id].ending && reached.has(id))).toBe(true);
});

it('公开对质需要两份证据，单份证据仍可选择登船或撤离', () => {
  const [publicHearing, fightRoute, retreat] = CHAPTER6_NODES.f04.choices;
  expect(missingStoryItems(publicHearing, [FERRY_LEDGER])).toEqual([FERRY_TESTIMONY]);
  expect(missingStoryItems(publicHearing, [FERRY_LEDGER, FERRY_TESTIMONY])).toEqual([]);
  expect(missingStoryItems(fightRoute, [])).toEqual([]);
  expect(missingStoryItems(retreat, [])).toEqual([]);
});
