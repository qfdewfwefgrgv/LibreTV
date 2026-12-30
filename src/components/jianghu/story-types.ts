import type { FerryContractId } from './ferry-contracts';

export type Chapter = 1 | 2 | 3 | 4 | 5 | 6;
export type EndingKey = 'lord' | 'hermit' | 'demon' | 'death' | 'ferry';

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
};

export type StoryNode = {
  id: string;
  chapter: Chapter;
  title: string;
  text: string;
  choices: Choice[];
  ending?: EndingKey | 'judge';
};

export function missingStoryItems(choice: Choice, inventory: readonly string[]): string[] {
  return choice.requiresItems?.filter((item) => !inventory.includes(item)) ?? [];
}
