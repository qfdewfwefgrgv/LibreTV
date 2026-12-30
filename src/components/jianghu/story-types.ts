import type { FerryContractId } from './ferry-contracts';

export type Chapter = 1 | 2 | 3 | 4 | 5 | 6;
export type EndingKey = 'lord' | 'hermit' | 'demon' | 'death' | 'ferry';
export type StoryFlag = 'su-trust' | 'shared-names' | 'spared-yin';

export type Effects = {
  hp?: number;
  qi?: number;
  wit?: number;
  chivalry?: number;
  silver?: number;
  items?: string[];
  removeItems?: string[];
};

export type Combat = {
  enemy: string;
  difficulty: number;
  win: string;
  lose: string;
  loseHp?: number;
  town?: string;
  quest?: string;
  prison?: string;
  ferry?: FerryContractId;
};

export type Choice = {
  label: string;
  effects?: Effects;
  combat?: Combat;
  next: string;
  requiresItems?: readonly string[];
  requiresFlag?: StoryFlag;
  remembers?: StoryFlag;
};

export type StoryNode = {
  id: string;
  chapter: Chapter;
  title: string;
  text: string;
  choices: Choice[];
  echoes?: { flag: StoryFlag; text: string }[];
  ending?: EndingKey | 'judge';
};

export function missingStoryItems(choice: Choice, inventory: readonly string[]): string[] {
  return choice.requiresItems?.filter((item) => !inventory.includes(item)) ?? [];
}

export function storyText(node: StoryNode, flags: readonly StoryFlag[]): string {
  return [node.text, ...(node.echoes ?? []).filter(({ flag }) => flags.includes(flag)).map(({ text }) => text)].join('\n\n');
}

/** 败北承受剧情注明的伤势。仍有气血时，认输不会借结算回血。 */
export function storyDefeatHealth(health: number, battleHealth: number, maxHealth: number, injury?: number): number {
  const recovery = injury === undefined ? Math.round(maxHealth * 0.15) : health - injury;
  return Math.max(1, Math.min(recovery, battleHealth > 0 ? battleHealth : maxHealth));
}
