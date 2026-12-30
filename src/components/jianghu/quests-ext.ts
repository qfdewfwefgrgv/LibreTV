/**
 * 多步任务链与主线挂钩支线
 */

export type QuestKind = '除害' | '寻物' | '护送' | '链式';
export type QuestAction = 'fight' | 'explore' | 'gather' | 'mine' | 'dig' | 'brew' | 'forge' | 'deliver' | 'talk';

type QuestItems = { names: readonly string[]; count: number };

export type QuestStep = {
  id: string;
  hint: string;
  /** 完成该步需要的动作标记 */
  action: QuestAction;
  requires?: QuestItems;
  handover?: QuestItems;
};

export type QuestDef = {
  id: string;
  title: string;
  kind: QuestKind;
  scene: string;
  desc: string;
  minLevel: number;
  enemy?: string;
  difficulty?: number;
  reward: { exp: number; silver: number; contribution?: number; items?: string[] };
  /** 多步链：有则按 progress 推进 */
  steps?: QuestStep[];
  /** 完成后解锁的下一任务 */
  nextQuestId?: string;
  /** 主线标记：余烬等 */
  tag?: string;
};

export const QUEST_CHAINS: QuestDef[] = [
  {
    id: 'q-fuzhou-chain',
    title: '榕城三残图',
    kind: '链式',
    scene: 'fuzhou',
    minLevel: 3,
    tag: '寻宝',
    desc: '集齐三片藏宝图碎片 → 榕下挖宝 → 将一件紫装交还坊间老人。',
    steps: [
      { id: 'collect', hint: '集齐 3 片藏宝图碎片后，在悬赏里交验残图', action: 'talk', requires: { names: ['藏宝图碎片'], count: 3 } },
      { id: 'dig', hint: '在悬赏的场景探索里使用「挖宝」', action: 'dig' },
      { id: 'return', hint: '交还一件未穿戴的紫装，可先到行囊卸下装备', action: 'deliver', handover: {
        names: ['青冥剑', '支离', '摘音剑', '金刀', '非攻', '修罗刀', '乌缕衣', '紫金护手', '青云戒', '冰蚕手套'], count: 1,
      } },
    ],
    reward: { exp: 120, silver: 80, contribution: 15, items: ['金创药', '金创药', '草药'] },
  },
  {
    id: 'q-ember-scout',
    title: '余烬探旗',
    kind: '链式',
    scene: 'peak',
    minLevel: 8,
    tag: '余烬',
    enemy: '魔教护法',
    difficulty: 40,
    desc: '探明雁荡黑旗虚实：先探路，再除护法哨卫，最后回报华山。',
    steps: [
      { id: 'scout', hint: '在悬赏的场景探索里选择「打探」', action: 'explore' },
      { id: 'fight', hint: '击败魔教护法哨卫', action: 'fight' },
      { id: 'report', hint: '在悬赏里回报华山', action: 'talk' },
    ],
    reward: { exp: 180, silver: 120, contribution: 25, items: ['还魂草'] },
    nextQuestId: 'q-ember-letter',
  },
  {
    id: 'q-ember-letter',
    title: '血书真伪',
    kind: '链式',
    scene: 'huashan',
    minLevel: 9,
    tag: '余烬',
    desc: '核对殷无咎血书：寻物证 → 破庙问老者 → 交出物证。',
    steps: [
      { id: 'find', hint: '带着「无名琴谱」或一片「藏宝图碎片」到悬赏交验', action: 'talk', requires: { names: ['无名琴谱', '藏宝图碎片'], count: 1 } },
      { id: 'ask', hint: '在悬赏里向破庙老者求证', action: 'talk' },
      { id: 'submit', hint: '向老者提交琴谱或一片藏宝图碎片', action: 'deliver', handover: { names: ['藏宝图碎片', '无名琴谱'], count: 1 } },
    ],
    reward: { exp: 200, silver: 100, contribution: 20, items: ['灵芝散'] },
  },
  {
    id: 'q-temple-elder',
    title: '破庙老人',
    kind: '护送',
    scene: 'temple',
    minLevel: 2,
    tag: '主线支线',
    enemy: '山贼头目',
    difficulty: 10,
    desc: '灰衣老者要去洛阳城南上香，路上有山贼。护送他抵达。',
    reward: { exp: 55, silver: 30, contribution: 8, items: ['金创药'] },
  },
  {
    id: 'q-valley-herb',
    title: '药王谷急采',
    kind: '寻物',
    scene: 'valley',
    minLevel: 4,
    tag: '主线支线',
    desc: '药王谷缺草药炼忘忧散的引子，采满 5 株草药交还。',
    steps: [
      { id: 'gather', hint: '凑齐 5 株草药后，在悬赏里交验药材', action: 'talk', requires: { names: ['草药'], count: 5 } },
      { id: 'deliver', hint: '交付 5 株草药', action: 'deliver', handover: { names: ['草药'], count: 5 } },
    ],
    reward: { exp: 70, silver: 40, contribution: 10, items: ['还魂草', '草药'] },
  },
  {
    id: 'q-ally-token',
    title: '盟主令影',
    kind: '除害',
    scene: 'huashan',
    minLevel: 10,
    tag: '主线支线',
    enemy: '血手堂杀手',
    difficulty: 35,
    desc: '有人假传盟主令在华山脚下勒索商队，去揭穿并除害。',
    reward: { exp: 160, silver: 90, contribution: 18, items: ['青玉哨'] },
  },
];

/** 任务进度存档结构 */
export type QuestProgress = Record<string, { step: number; done?: boolean }>;

export function questStep(q: QuestDef, progress: QuestProgress): QuestStep | undefined {
  return progress[q.id]?.done ? undefined : q.steps?.[progress[q.id]?.step ?? 0];
}

export function questBoardAction(q: QuestDef, progress: QuestProgress, tracked: boolean): string {
  if (!q.steps) return q.kind === '寻物' ? '跑一趟' : '接取';
  const step = questStep(q, progress);
  if (!step) return '领取奖励';
  if (step.action === 'fight') return '开始战斗';
  if (step.action === 'deliver') return '交付';
  if (step.action === 'talk') return step.requires ? '交验物品' : '对话';
  if (!tracked) return '追踪';
  return step.action === 'forge' || step.action === 'brew' ? '前往行囊' : '已追踪';
}

export function questItems(
  required: QuestItems, inventory: readonly string[], equipped: readonly (string | null)[] = [],
): string[] | null {
  const remaining = [...inventory];
  for (const item of equipped) {
    const index = item ? remaining.indexOf(item) : -1;
    if (index >= 0) remaining.splice(index, 1);
  }
  const picked = required.names.flatMap((name) => remaining.filter((item) => item === name)).slice(0, required.count);
  return picked.length === required.count ? picked : null;
}

export function questStepHint(q: QuestDef, progress: QuestProgress): string {
  const steps = q.steps;
  if (!steps?.length) return q.desc;
  const st = progress[q.id];
  if (st?.done) return '已完成';
  const idx = st?.step ?? 0;
  if (idx >= steps.length) return '可再次接取以领取奖励';
  return `第 ${idx + 1}/${steps.length} 步：${steps[idx].hint}`;
}

export function advanceQuestStep(
  progress: QuestProgress,
  questId: string,
  action: QuestAction,
  quests: QuestDef[],
): { progress: QuestProgress; completedId?: string; message?: string } {
  const q = quests.find((x) => x.id === questId);
  if (!q?.steps?.length) return { progress };
  const cur = progress[questId] ?? { step: 0 };
  if (cur.done) return { progress };
  const step = q.steps[cur.step];
  if (!step || step.action !== action) return { progress };
  const nextStep = cur.step + 1;
  if (nextStep >= q.steps.length) {
    return {
      progress: { ...progress, [questId]: { step: nextStep, done: false } },
      message: `【任务】「${q.title}」步骤已齐，请再次接取以领奖。`,
    };
  }
  return {
    progress: { ...progress, [questId]: { step: nextStep } },
    message: `【任务】「${q.title}」进度 ${nextStep}/${q.steps.length}`,
  };
}
