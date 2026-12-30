import type { StoryNode } from './story-types';

/**
 * 第四章 · 余烬：华山论剑后的余波
 * 节点 id: d01–d10，汇入既有结局
 */

/** 第四章节点：从 c08 切入 */
export const CHAPTER4_NODES: Record<string, StoryNode> = {
  d01: {
    id: 'd01',
    chapter: 4,
    title: '余烬初燃',
    text:
      '华山的盟书还未收起，山下又竖起半截黑旗。苏挽送来一封血书，印是殷无咎旧用的，墨迹却避开了原先那一道缺口。「雁荡没找着尸首，」她说，「但这封信未必是活着的那个人写的。先想明白，谁最希望我们信以为真。」',
    choices: [
      { label: '率轻骑再探雁荡', effects: { chivalry: 3, silver: -20 }, next: 'd02' },
      { label: '先安抚三十六派，稳住人心', effects: { wit: 4, chivalry: 2 }, next: 'd02' },
      { label: '独自夜行，查清血书真伪', effects: { wit: 6, hp: -4 }, next: 'd02' },
    ],
  },
  d02: {
    id: 'd02',
    chapter: 4,
    title: '黑旗再起',
    text:
      '残坛废墟里，半截黑旗在风里啪啪作响。魔教左护法带着十余名死士守在断桥，他看见你，冷笑：「盟主？不过是华山上的戏文。教主的刀，还在等你。」',
    choices: [
      {
        label: '拔刀过桥，正面对决',
        combat: { enemy: '魔教护法', difficulty: 48, win: 'd03', lose: 'd02b', loseHp: 28 },
        next: 'd03',
      },
      { label: '绕道谷底，偷袭旗杆', effects: { wit: 5, hp: -8 }, next: 'd03' },
      { label: '喊话劝降，许以生路', effects: { chivalry: 5, qi: 2 }, next: 'd03' },
    ],
  },
  d02b: {
    id: 'd02b',
    chapter: 4,
    title: '断桥血战',
    text:
      '你被护法拉下断桥，半身浸在冰水里。苏挽的剑光从上方劈开水面，将你拖上岸。护法并未追击——他只是把黑旗插得更深：「有本事，来总坛见教主。」',
    choices: [
      { label: '疗伤后继续上山', effects: { hp: 15, silver: -10 }, next: 'd03' },
      {
        label: '咬牙再战护法',
        combat: { enemy: '魔教护法', difficulty: 52, win: 'd03', lose: 'end-death', loseHp: 35 },
        next: 'd03',
      },
    ],
  },
  d03: {
    id: 'd03',
    chapter: 4,
    title: '门派裂隙',
    text:
      '从断桥捎回的旗布，背面缝着两份不同的名册。一份是被逐下山的旧部，一份是说服他们领粮的船帮。少林、武当都有人要你即刻办残党，也都有人认出了名单上的本门人。你决定先叫诸派给个交代，再去问破庙里记名字的人。',
    choices: [
      { label: '公开责难，重申三规', effects: { chivalry: 6, wit: 2 }, next: 'd04' },
      { label: '私下调和，各退一步', effects: { wit: 7, silver: -30 }, next: 'd04' },
      { label: '冷眼旁观，先办残党', effects: { chivalry: -3, qi: 4 }, next: 'd04' },
    ],
  },
  d04: {
    id: 'd04',
    chapter: 4,
    title: '破庙重逢',
    text:
      '破庙里有人用剑鞘压着一本薄册。灰衣老者自称曾替血手堂记名，早年也给沈家的镖队验过印。他不求你原谅，只指着最早的一页：「假印刻齐三齿，用来冒领；旧印缺一齿。前些日子冒教主名写信的人，去药王谷买过伤药。」',
    choices: [
      { label: '追问暗纹来历', effects: { wit: 6 }, next: 'd05' },
      { label: '拱手致谢，不问旧事', effects: { chivalry: 4 }, next: 'd05' },
      { label: '拔刀试他深浅', effects: { qi: 3, chivalry: -2 }, next: 'd05' },
    ],
  },
  d05: {
    id: 'd05',
    chapter: 4,
    title: '药谷密信',
    text:
      '药王谷的回信说，一名右手无伤的客人拿着教主的信物来买药。苏挽记得，雁荡那一战殷无咎的右手已经握不住刀。药婆把两人的药单分开写好，又添了一包留作路上救急的草药：「忘忧散谁都能求，伤在哪一只手可不是药能改的。」',
    choices: [
      { label: '拒绝忘忧，记住一切', effects: { chivalry: 5, wit: 3 }, next: 'd06' },
      { label: '收下一剂，以备不时', effects: { items: ['还魂草'], silver: -15 }, next: 'd06' },
      { label: '去药谷查清炼药之人', effects: { wit: 4, hp: -5 }, next: 'd06' },
    ],
  },
  d06: {
    id: 'd06',
    chapter: 4,
    title: '残影殷无咎',
    text:
      '雁荡旧阶上，穿教主旧袍的人转过来，右手好端端地握着刀。他自承是替身，说黑旗要的是一个能叫旧部低头的名字。说话间他把写着地宫方位的牌子放在阶前：「真身还在华山北麓。你若愿到那里问，就别拿我当他。」',
    choices: [
      {
        label: '拆穿替身，逼问真身所在',
        combat: { enemy: '黑旗替身', difficulty: 58, win: 'd07', lose: 'd06b', loseHp: 30 },
        next: 'd07',
      },
      { label: '放他走，换一句实话', effects: { wit: 5, chivalry: 2 }, next: 'd07' },
      { label: '一刀两断，不留后患', effects: { chivalry: -4, qi: 4 }, next: 'd07' },
    ],
  },
  d06b: {
    id: 'd06b',
    chapter: 4,
    title: '替身之局',
    text:
      '替身的刀虽虚，却足以让你吐血。他临走丢下一枚令牌：「地宫在华山北麓。去或不去，随你。」苏挽扶住你：「若真是他……这一趟，不能一个人去。」',
    choices: [
      { label: '与苏挽同往地宫', effects: { chivalry: 4, hp: 10 }, next: 'd07' },
      { label: '独自赴约', effects: { wit: 3, qi: 5 }, next: 'd07' },
      { label: '毁掉令牌，不入圈套', effects: { chivalry: 2 }, next: 'd08' },
    ],
  },
  d07: {
    id: 'd07',
    chapter: 4,
    title: '地宫终局',
    text:
      '北麓地宫冷得能看见呼出的白气。殷无咎把刀横在膝上，右手两指仍拢不住。他认得雁荡的伤，也认得谁肯借他的名号换粮。「我治不得他们了，」他说，「你若也只打算换旗，半年后死在台阶上的还是这些人。」',
    choices: [
      {
        label: '以盟主之名，再战一刀',
        combat: { enemy: '殷无咎', difficulty: 78, win: 'd08', lose: 'd07b', loseHp: 45 },
        next: 'd08',
      },
      {
        label: '示弱诱敌，寻其旧伤',
        combat: { enemy: '殷无咎', difficulty: 68, win: 'd08', lose: 'd07b', loseHp: 35 },
        next: 'd08',
      },
      { label: '提出共立规矩，刀下留人', effects: { chivalry: 6, wit: 4 }, remembers: 'spared-yin', next: 'd08' },
    ],
  },
  d07b: {
    id: 'd07b',
    chapter: 4,
    title: '地宫败局',
    text:
      '你跪在地宫青石上，耳鸣如潮。殷无咎收刀：「你若死在这里，华山的规矩只是笑话。」他留给你半盏灯：「爬出去，或者留下——当我最后一个弟子。」',
    choices: [
      {
        label: '燃尽余力，最后一搏',
        effects: { hp: -12, qi: -8 },
        combat: { enemy: '殷无咎', difficulty: 72, win: 'd08', lose: 'end-death', loseHp: 50 },
        next: 'd08',
      },
      { label: '接受魔教收编', effects: { chivalry: -22 }, next: 'end-demon' },
      { label: '弃刀爬出，从此不问', next: 'end-hermit' },
    ],
  },
  d08: {
    id: 'd08',
    chapter: 4,
    title: '余烬落定',
    text:
      '黑旗暂时撤下，随旗来的船却趁夜卸完货走了。苏挽在栈桥捡到一张盖了北运官印的路凭，背面还有补刻的三齿印。无论地宫里那个人能不能再掌事，肯替这套假账放船的人都还在。华山的鼓已经响了，朝廷的使者也在山前等你。',
    echoes: [{ flag: 'spared-yin', text: '你留了殷无咎一命。他依约叫余部撤掉两处截人的哨口，还托人捎来一句话：「替人开口时，先问他愿不愿你替他说。」' }],
    choices: [
      { label: '执令回华山，先看朝廷怎么说', effects: { chivalry: 8 }, next: 'e01' },
      { label: '把令交还群雄，抽身而去', next: 'end-hermit' },
      { label: '收编残党，另立门户', effects: { chivalry: -12, qi: 6 }, next: 'end-demon' },
    ],
  },
};

export const CHAPTER4_LABEL = '第四章 · 余烬';

export const CHAPTER4_SCENES: Record<string, string> = {
  d01: 'huashan',
  d02: 'peak',
  d02b: 'ferry',
  d03: 'jiangnan',
  d04: 'temple',
  d05: 'valley',
  d06: 'peak',
  d06b: 'mist',
  d07: 'dungeon',
  d07b: 'dungeon',
  d08: 'huashan',
};
