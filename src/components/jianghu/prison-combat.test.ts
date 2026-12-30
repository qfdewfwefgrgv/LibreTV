import { expect, it } from 'vitest';
import { BOSS_NAMES, prisonBossAction } from './combat-ext';
import { DEEP_PRISON_BOSS } from './prison';

it('封门客换阶段先蓄势，后续回合才落刀，同阶段不重复触发', () => {
  expect(BOSS_NAMES.has(DEEP_PRISON_BOSS)).toBe(true);
  expect(prisonBossAction(1, 1, false)).toBeUndefined();
  expect(prisonBossAction(2, 1, false)).toBe('charge');
  expect(prisonBossAction(2, 2, true)).toBe('rage');
  expect(prisonBossAction(2, 2, false)).toBeUndefined();
  expect(prisonBossAction(3, 2, false)).toBe('charge');
});
