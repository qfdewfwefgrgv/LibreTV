import { JIANGHU_CHAPTER6_TITLES as titles } from '@/lib/jianghu-meta';
import type { StoryNode } from './story-types';

export const FERRY_LEDGER = '照夜粮册';
export const FERRY_TESTIMONY = '船工证词';
export const FERRY_STORY_BOSS = '裴照川';

export const CHAPTER6_NODES: Record<string, StoryNode> = {
  f01: {
    id: 'f01', chapter: 6, title: titles.f01,
    text: '雁门粮账补平之后，你查到三艘粮船挂着新印却从未抵岸。到了照夜渡，渡头的灯一盏也没亮。卖汤的姑娘指了指空仓，又指了指水闸：「账在岸上，人还在水里。天亮前只能先顾一样。」',
    choices: [
      { label: '先去空仓，查清粮船上的印', next: 'f02' },
      { label: '先下水闸，找失踪的掌舵人', next: 'f03' },
    ],
  },
  f02: {
    id: 'f02', chapter: 6, title: titles.f02,
    text: '空仓地上只有霉米，仓册却写着「已放粮」。你把三枚印拓在纸上，发现最旧的一枚来自雁门。仓外有人报更，两个脚夫正等值夜人换班。',
    choices: [
      { label: '带走粮册，趁换班追问掌舵人', effects: { items: [FERRY_LEDGER], wit: 4 }, next: 'f03' },
      { label: '把粮册送到渡头，立刻约见管事', effects: { items: [FERRY_LEDGER] }, next: 'f04' },
    ],
  },
  f03: {
    id: 'f03', chapter: 6, title: titles.f03,
    text: '闸底泊着一条被凿了缝的小舟。掌舵人央你别问姓名，只求把孩子先送上岸。他愿留下证词，但巡闸的人已从两边逼过来。',
    choices: [
      { label: '把孩子背上岸，留下掌舵人的证词', effects: { hp: -5, chivalry: 6, items: [FERRY_TESTIMONY] }, next: 'f04' },
      { label: '先藏好父子，轻装去渡头会合', effects: { chivalry: 3 }, next: 'f04' },
    ],
  },
  f04: {
    id: 'f04', chapter: 6, title: titles.f04,
    text: '天边刚见亮，渡会门前已经站满等粮的人。苏挽借来一张长桌，把渡契摊在众人面前：「要让同一笔粮再也卖不出去，账和人都得在场作证。」水闸外，裴照川的船也在等你。',
    choices: [
      { label: '把粮册和证词一起摆上长桌', requiresItems: [FERRY_LEDGER, FERRY_TESTIMONY], effects: { chivalry: 8 }, next: 'f05' },
      { label: '登船拦住裴照川，保住这一批粮', next: 'f06' },
      { label: '先把证人带离渡口，粮船等天亮再追', effects: { chivalry: 2 }, next: 'f09' },
    ],
  },
  f05: {
    id: 'f05', chapter: 6, title: titles.f05,
    text: '船工认出了印，也认出了改账的人。原本躲在街角的商户一个个走上来签名。裴照川肯放粮，却要你把证人的名字交给他，换这笔账在渡口就此了结。',
    choices: [
      { label: '由渡会共同具名，带粮册和证人离场', effects: { chivalry: 5, items: ['照夜渡契'] }, next: 'f07' },
      { label: '封存姓名，先把眼前这船粮卸下', effects: { wit: 3 }, next: 'f08' },
    ],
  },
  f06: {
    id: 'f06', chapter: 6, title: titles.f06,
    text: '裴照川站在舱门边，把一截缆绳拢进手心：「我管过三年渡口，只见过等吃的人，没见过讲理的船。」他一甩手，艄公已经推篙离岸。',
    choices: [
      { label: '上舷迎战，夺回粮船的舵', combat: { enemy: FERRY_STORY_BOSS, difficulty: 48, win: 'f08', lose: 'f06b' }, next: 'f08' },
      { label: '打手势叫岸上的人先散，护送证人撤离', effects: { chivalry: 3 }, next: 'f09' },
    ],
  },
  f06b: {
    id: 'f06b', chapter: 6, title: titles.f06b,
    text: '你被浪打下船，靠一段断桩才爬回岸。苏挽在芦苇里给你包扎：「船还会回来。先把人带走，这一仗没有白打。」',
    choices: [{ label: '收拢等在岸边的人，另找一条渡船', effects: { hp: 20 }, next: 'f09' }],
  },
  f07: {
    id: 'f07', chapter: 6, title: titles.f07,
    text: '照夜渡复开那晚，掌舵人的孩子把第一盏灯挂上船头。粮册放在公廨，每个卸货人都能翻。渡会另外留下一块空木牌，给愿意值夜、护送往来船只的人报名。',
    choices: [{ label: '在渡约上落笔，收卷归去', next: 'f-end-ferry' }],
  },
  f08: {
    id: 'f08', chapter: 6, title: titles.f08,
    text: '第一批粮终于卸在岸边，证人也安全离开。那张没署姓名的证词留在渡会。往后的船仍要有人护送，渡会把几趟最难走的差事写在了木牌上。',
    choices: [{ label: '把渡约交给船工，收卷归去', next: 'f-end-ferry' }],
  },
  f09: {
    id: 'f09', chapter: 6, title: titles.f09,
    text: '没能拦下的粮船出了湾，人却都活着上岸。第二日，渡会从别处调来一船粗米，只够熬一夜的粥。门前的木牌上写着下一趟护送的时辰。',
    choices: [{ label: '把后面的夜渡交给渡会，收卷归去', next: 'f-end-ferry' }],
  },
  'f-end-ferry': {
    id: 'f-end-ferry', chapter: 6, title: '渡灯未熄', text: '', choices: [], ending: 'ferry',
  },
};

export const CHAPTER6_EPILOGUES = ['f07', 'f08', 'f09'];
export const CHAPTER6_SCENES: Record<string, string> = {
  f01: 'ferry', f02: 'hanyang', f03: 'dungeon', f04: 'ferry',
  f05: 'fuzhou', f06: 'ferry', f06b: 'mist', f07: 'ferry', f08: 'ferry', f09: 'ferry', 'f-end-ferry': 'ferry',
};
