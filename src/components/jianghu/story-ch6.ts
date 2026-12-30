import { JIANGHU_CHAPTER6_TITLES as titles } from '@/lib/jianghu-meta';
import type { StoryNode } from './story-types';

export const FERRY_LEDGER = '照夜粮册';
export const FERRY_TESTIMONY = '船工证词';
export const FERRY_STORY_BOSS = '裴照川';

export const CHAPTER6_NODES: Record<string, StoryNode> = {
  f01: {
    id: 'f01', chapter: 6, title: titles.f01,
    text: '照夜渡贴着停渡告示，等粮的人却还在排队。卖汤姑娘认出你手里那三张北运船票：「上回我娘也排了这么久。第二日账上就写她领过，她人还在渡头。」她指向空仓和水闸，一处能找到改账的印，一处还有亲眼见船出闸的人。',
    choices: [
      { label: '先去空仓，查清粮船上的印', next: 'f02' },
      { label: '先下水闸，找失踪的掌舵人', next: 'f03' },
    ],
  },
  f02: {
    id: 'f02', chapter: 6, title: titles.f02,
    text: '空仓只剩一层霉米壳。雁门官印批准装船，缺一齿的洛阳旧印认的是原船，三齿齐全的假印则用来签收根本没到岸的粮。仓簿里还夹着一张旧运单：沈老镖头发现自己的印被仿刻，带原册下船作证，当夜被裴照川扣在仓里，次晨记作「失足落水」。那行字下面，盖的正是齐全的三齿印。',
    choices: [
      { label: '带走粮册，趁换班追问掌舵人', effects: { items: [FERRY_LEDGER], wit: 4 }, next: 'f03' },
      { label: '把粮册送到渡头，立刻约见管事', effects: { items: [FERRY_LEDGER] }, next: 'f04' },
    ],
  },
  f03: {
    id: 'f03', chapter: 6, title: titles.f03,
    text: '闸底的小船漏水。掌舵人曾照命改过一次签条，如今他家也在领不到粮的人里。他愿意作证，条件只有一个：先让孩子上岸，签名时别把孩子的名字也写进去。巡闸的人从两边逼来，苏挽在另一条岸道等你回话。',
    choices: [
      { label: '把孩子背上岸，留下掌舵人的证词', effects: { hp: -5, chivalry: 6, items: [FERRY_TESTIMONY] }, next: 'f04' },
      { label: '先藏好父子，轻装去渡头会合', effects: { chivalry: 3 }, next: 'f04' },
      {
        label: '按旧约联络苏挽，请她从岸道接应父子',
        requiresFlag: 'su-trust',
        effects: { chivalry: 6, items: [FERRY_TESTIMONY] },
        next: 'f04',
      },
    ],
  },
  f04: {
    id: 'f04', chapter: 6, title: titles.f04,
    text: '苏挽先把渡会的旧契摊在长桌上：「只拿一册，管事会说那是错印；只带一个人上来，他会说船工想赖账。」等粮的人围满了渡头。过闸之前，裴照川的船还拦得下；凑齐粮册和口供，也可以请渡会当众核对。',
    choices: [
      { label: '把粮册和证词一起摆上长桌', requiresItems: [FERRY_LEDGER, FERRY_TESTIMONY], effects: { chivalry: 8 }, next: 'f05' },
      { label: '登船拦住裴照川，保住这一批粮', next: 'f06' },
      { label: '先护送岸上的人，粮船等天亮再追', effects: { chivalry: 2 }, next: 'f09' },
    ],
  },
  f05: {
    id: 'f05', chapter: 6, title: titles.f05,
    text: '舵工认出自己被逼签过的票，旁边一个卖米人也认出他父亲的名字。裴照川承认转卖，肯放这一船粮，却想拿证人的姓名换封账。苏挽把渡契转向街坊：「不妨在公开的抄本上保住证人，核账的人共同署名。真要追究，也先来问我们。」',
    choices: [
      { label: '由渡会共同具名，带粮册和证人离场', effects: { chivalry: 5, items: ['照夜渡契'] }, next: 'f07' },
      { label: '封存姓名，先把眼前这船粮卸下', effects: { wit: 3 }, next: 'f08' },
    ],
  },
  f06: {
    id: 'f06', chapter: 6, title: titles.f06,
    text: '裴照川把缆绳拢进手心。他说旧灾年船帮靠自己垫银才没散，后来账上见死人比活人好说话，他也就一直用下去。你看见粮袋已经堆到舱门前，等在岸上的人连买一斗的银钱都拿不出。他一摆手，艄公推篙离岸。',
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
    text: '照夜渡复开的夜里，掌舵人的孩子挂起第一盏灯。渡会把真册抄成三份，送一份还给洛阳，让青牛村等地核对；另外两份留在渡口和粮仓，谁卸货谁按印。苏挽把父亲当年签过的那栏也抄进去。她没有划去姓氏，特意把当时领不到粮的人补在旁边。',
    echoes: [{ flag: 'shared-names', text: '华山听过你发誓的几派也来了，这回签的是各门姓名。往后再发现谁替死人领粮，船户可以拿着同一份账上门问他们。' }],
    choices: [{ label: '在渡约上落笔，收卷归去', next: 'f-end-ferry' }],
  },
  f08: {
    id: 'f08', chapter: 6, title: titles.f08,
    text: '第一批粮卸下时，庄户自己上前过秤。这一船得以留下，转卖的另外两船仍要人去追。渡会将掌握的票据封存起来，优先安排船工和等粮的人安全离开。苏挽把空白的夜渡名单钉上墙：「先从下一条船做起。一次聚众，还守不住一整条路。」',
    choices: [{ label: '把渡约交给船工，收卷归去', next: 'f-end-ferry' }],
  },
  f09: {
    id: 'f09', chapter: 6, title: titles.f09,
    text: '那船粮没能追回，但在岸上等着的人都活了下来。第二日，几家船户凑来一舱粗米，先给孩子和老人煮粥。苏挽没有把账写成已经结清。她把没收到的粮记在明处，旁边标上下一趟护送的时辰，让后来的人知道还欠谁一船。',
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
