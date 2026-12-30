import { todayKey } from './prison';

export type FerryContractId = 'night-lantern' | 'grain-barge' | 'low-water';

type FerryReward = { silver: number; exp: number; fragments: number; items: string[] };

export type FerryContract = {
  id: FerryContractId;
  title: string;
  description: string;
  enemy: string;
  difficulty: number;
  minLevel: number;
  requires?: FerryContractId;
  reward: FerryReward;
  firstItem?: string;
};

export const FERRY_CONTRACTS: FerryContract[] = [
  {
    id: 'night-lantern', title: '护灯夜渡', description: '送两名点灯人过湾。截缆客用重拳逼人离舷，动手前先把气血补足。',
    enemy: '截缆客', difficulty: 18, minLevel: 6,
    reward: { silver: 65, exp: 85, fragments: 10, items: ['金创药'] },
  },
  {
    id: 'grain-barge', title: '押运春粮', description: '在水仓监追到浅滩前把粮船送出闸口。对手剑快，留意先手。',
    enemy: '水仓监', difficulty: 31, minLevel: 11, requires: 'night-lantern',
    reward: { silver: 120, exp: 145, fragments: 20, items: ['还魂草', '矿石'] },
  },
  {
    id: 'low-water', title: '退水查仓', description: '等水落后护送账房进旧仓。归潮客擅长蓄力和流血，清心丹能止血。',
    enemy: '归潮客', difficulty: 47, minLevel: 16, requires: 'grain-barge',
    reward: { silver: 200, exp: 230, fragments: 35, items: ['清心丹', '矿石', '矿石'] },
    firstItem: '巡渡符',
  },
];

type FerryClear = { wins: number; latestWin: number };
export type FerryState = Partial<Record<FerryContractId, FerryClear>>;

export function normalizeFerryState(input: unknown): FerryState {
  const state: FerryState = {};
  if (!input || typeof input !== 'object') return state;
  for (const { id } of FERRY_CONTRACTS) {
    const entry = (input as FerryState)[id];
    if (entry && Number.isSafeInteger(entry.wins) && entry.wins > 0 &&
      Number.isSafeInteger(entry.latestWin) && entry.latestWin > 0 &&
      Number.isFinite(new Date(entry.latestWin).valueOf())) {
      state[id] = { wins: entry.wins, latestWin: entry.latestWin };
    }
  }
  return state;
}

export function ferryContractBlock(state: FerryState, contract: FerryContract, level: number, now = Date.now()): string | null {
  if (contract.requires && !state[contract.requires]) {
    const prerequisite = FERRY_CONTRACTS.find(({ id }) => id === contract.requires);
    return '先完成' + (prerequisite?.title ?? '前置委托');
  }
  if (level < contract.minLevel) return '需 Lv.' + contract.minLevel;
  const latestWin = state[contract.id]?.latestWin;
  return latestWin && todayKey(latestWin) >= todayKey(now) ? '今日已完成' : null;
}

export function completeFerryContract(state: FerryState, contract: FerryContract, level: number, now = Date.now()) {
  if (ferryContractBlock(state, contract, level, now)) return null;
  const wins = state[contract.id]?.wins ?? 0;
  return {
    state: { ...state, [contract.id]: { wins: wins + 1, latestWin: now } } as FerryState,
    reward: {
      ...contract.reward,
      items: !wins && contract.firstItem ? [...contract.reward.items, contract.firstItem] : contract.reward.items,
    },
  };
}
