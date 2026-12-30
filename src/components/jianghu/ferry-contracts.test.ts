import { expect, it } from 'vitest';
import { completeFerryContract, FERRY_CONTRACTS, ferryContractBlock, normalizeFerryState } from './ferry-contracts';

const dayOne = new Date(2026, 11, 28, 10).valueOf();
const dayTwo = new Date(2026, 11, 29, 10).valueOf();

it('逐级开启委托，每日结算一次，跨天仍保留首次通关记录', () => {
  const [night, grain, ruins] = FERRY_CONTRACTS;
  expect(ferryContractBlock({}, night, 5, dayOne)).toBe('需 Lv.6');
  expect(completeFerryContract({}, grain, 16, dayOne)).toBeNull();
  const first = completeFerryContract({}, night, 16, dayOne)!;
  expect(completeFerryContract(first.state, night, 16, dayOne + 1_000)).toBeNull();
  expect(completeFerryContract(first.state, night, 16, dayOne - 86_400_000)).toBeNull();
  const second = completeFerryContract(first.state, grain, 16, dayOne)!;
  const third = completeFerryContract(second.state, ruins, 16, dayOne)!;
  expect(third.reward.items).toContain('巡渡符');
  const loaded = normalizeFerryState(JSON.parse(JSON.stringify(third.state)));
  const replay = completeFerryContract(loaded, ruins, 16, dayTwo)!;
  expect(replay.state['low-water']?.wins).toBe(2);
  expect(replay.reward.items).not.toContain('巡渡符');
});
