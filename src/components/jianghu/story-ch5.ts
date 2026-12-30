import type { StoryNode } from './story-types';

/**
 * 第五章 · 九州风雷
 * 华山论剑之后的江湖：朝廷招安、边关烽火、粮道暗账、军中内鬼。
 * 承接 d08「余烬落定」的「执令回华山」分支，后段可继续前往照夜渡。
 * 全部为原创剧情，未取自任何既有作品。
 */

export const CHAPTER5_LABEL = '第五章 · 九州风雷';

export const CHAPTER5_NODES: Record<string, StoryNode> = {
  e01: {
    id: 'e01',
    chapter: 5,
    title: '紫禁来使',
    text:
      '朝廷的钦差带着两份文书上华山。头一份封你护国，条件是解散诸派盟约；第二份是雁门缺粮的急报，纸角就盖着北运官印。苏挽把从黑旗船上拾来的路凭并在一旁：「这回既要救急，也得问问官船为何用着私印。」',
    choices: [
      { label: '接旨，换江湖一个太平', effects: { chivalry: -3, silver: 40 }, next: 'e02' },
      { label: '当众斥退，江湖不奉诏', effects: { chivalry: 5, wit: 2 }, next: 'e02' },
      { label: '虚与委蛇，先看清楚', effects: { wit: 6, chivalry: -2 }, next: 'e02' },
    ],
  },
  e02: {
    id: 'e02',
    chapter: 5,
    title: '北地狼烟',
    text:
      '雁门三封急报，一封说北骑破关，一封说边军缺粮，最后一封写着「已收齐，照常发放」。递第三封的驿卒嘴唇发白，袖里藏了半块给他孩子的硬饼。你眼下可以去救关门，也可以追回填报的人；两件事都拖不得。',
    choices: [
      { label: '点齐盟众，即刻北上', effects: { chivalry: 6, hp: -6 }, next: 'e03' },
      { label: '先遣斥候，摸清虚实', effects: { wit: 4, silver: -15 }, next: 'e03' },
      { label: '按下不发，先查朝中动静', effects: { chivalry: -6, wit: 3 }, next: 'e04' },
    ],
  },
  e03: {
    id: 'e03',
    chapter: 5,
    title: '雁门初战',
    text:
      '雁门关外的风像刀子。北骑千夫长策马立于坡上，甲胄上结着冰，他抬刀指向你：「南人也会用刀？让我看看。」身后的关墙塌了半截，守军只剩百余人。',
    choices: [
      {
        label: '出关迎战，护住关门',
        combat: { enemy: '鞑靼千夫长', difficulty: 62, win: 'e05', lose: 'e03b', loseHp: 32 },
        next: 'e05',
      },
      { label: '据关死守，以逸待劳', effects: { wit: 4, hp: -10 }, next: 'e05' },
      { label: '夜袭马厩，断其马力', effects: { wit: 6, hp: -8 }, next: 'e05' },
    ],
  },
  e03b: {
    id: 'e03b',
    chapter: 5,
    title: '残夜溃退',
    text:
      '你被亲随拖回关内，肩上插着半截断箭。关墙的火还在烧，北骑在关下叫骂。有人把最后一坛酒递过来：「盟主，撑不住了。」',
    choices: [
      {
        label: '收拢残兵，再战一场',
        effects: { hp: -12 },
        combat: { enemy: '鞑靼千夫长', difficulty: 66, win: 'e05', lose: 'end-death', loseHp: 45 },
        next: 'e05',
      },
      { label: '退回关内，先稳军心', effects: { hp: 12, chivalry: -3 }, next: 'e04' },
      { label: '孤身夜袭，赌一线生机', effects: { wit: 4, hp: -14 }, next: 'e05' },
    ],
  },
  e04: {
    id: 'e04',
    chapter: 5,
    title: '粮道暗账',
    text:
      '老吏把三个月的回单摊开，北运官印压着三齿假印。少的粮被账房拆成小批，写给了死人；剩下一批顺水倒回南边。老吏愿按指印作证，只求先把今夜还能送到关上的粮放出去。',
    choices: [
      { label: '暗查账册，顺藤摸瓜', effects: { wit: 6 }, next: 'e05' },
      { label: '当众揭发，立威军中', effects: { chivalry: 5, hp: -8 }, next: 'e05' },
      { label: '私下要挟，换一半粮银', effects: { chivalry: -8, silver: 120 }, next: 'e05' },
    ],
  },
  e05: {
    id: 'e05',
    chapter: 5,
    title: '军中内鬼',
    text:
      '粮官带弓手堵住仓门，亲手把卸货票撕了一半。「军里要粮，过路要钱，」他瞥了一眼弓手说，「跟了我才有饭吃。」仓里有人指认北运官印来自中军大帐。你得决定是先夺人、先夺粮，还是把弓手劝离这宗案子。',
    choices: [
      {
        label: '拔刀拿下他',
        combat: { enemy: '黑心粮官', difficulty: 55, win: 'e06', lose: 'e05b', loseHp: 26 },
        next: 'e06',
      },
      { label: '喊话散其众，只究首恶', effects: { chivalry: 5, wit: 3 }, next: 'e06' },
      { label: '退一步，先保粮车', effects: { hp: -4, silver: -30, wit: 1 }, next: 'e06' },
    ],
  },
  e05b: {
    id: 'e05b',
    chapter: 5,
    title: '刀下留人',
    text:
      '粮官的人把你按倒，却忽听仓外有人报了十几个欠粮户的姓名。弓手听见自家名字，先放了弓。苏挽趁他们迟疑救下你，回过来时粮官只剩一名亲信。他主动交出半张转运票，求你别当场杀他。',
    choices: [
      { label: '放他走，换一份口供', effects: { wit: 5, chivalry: -2 }, next: 'e06' },
      { label: '就地正法，以正军心', effects: { chivalry: -4, qi: 4 }, next: 'e06' },
      { label: '押送军法，按律处置', effects: { chivalry: 3 }, next: 'e06' },
    ],
  },
  e06: {
    id: 'e06',
    chapter: 5,
    title: '镇北侯',
    text:
      '中军大帐里，镇北侯承认他默许过一次调粮，用作换北骑退兵的筹码。后来三齿印就被借去转手卖粮，他仍不肯查。「我可以让关内先吃上饭，」他说，「但你要翻开南去的账，他们会来找你。」外头弓已上弦，账册和守军都在等你的决定。',
    choices: [
      {
        label: '当面对质，不走退路',
        combat: { enemy: '镇北侯', difficulty: 74, win: 'e07', lose: 'e06b', loseHp: 40 },
        next: 'e07',
      },
      { label: '以账册换退兵之约', effects: { wit: 8 }, next: 'e07' },
      { label: '请钦差出面裁断', effects: { silver: -80, chivalry: 4 }, next: 'e07' },
    ],
  },
  e06b: {
    id: 'e06b',
    chapter: 5,
    title: '帐前受缚',
    text:
      '绳索勒进手腕，帐里的炭火映着镇北侯的半张脸：「江湖人讲义气，可义气救不了边关。你若肯低头，这些人我都可以放。」',
    choices: [
      {
        label: '挣脱再战，宁折不弯',
        effects: { hp: -15 },
        combat: { enemy: '镇北侯', difficulty: 78, win: 'e07', lose: 'end-death', loseHp: 50 },
        next: 'e07',
      },
      { label: '认下罪名，换部众活命', effects: { chivalry: 2, hp: -10 }, next: 'e07' },
      { label: '应下北廷招揽', effects: { chivalry: -25 }, next: 'end-demon' },
    ],
  },
  e07: {
    id: 'e07',
    chapter: 5,
    title: '黄河解冻',
    text:
      '春汛到时，关内的仓终于开了一次。驿卒家的孩子分到第一碗粥，北骑退到关外。钦差拿来封诏，苏挽却留下三张未签收的船票：「这三条船沿旧路南下，到照夜渡便没了信。雁门能吃一季，那里的人还得想法过今晚。」',
    choices: [
      { label: '受封领职，以庙堂护江湖', effects: { chivalry: 4, silver: 80 }, next: 'e08' },
      { label: '辞爵归山，把令交还群雄', effects: { chivalry: 6, wit: 2 }, next: 'end-hermit' },
      { label: '拥兵自重，另立规矩', effects: { chivalry: -14, qi: 6 }, next: 'end-demon' },
      { label: '暂缓受封，沿失踪的粮船南下', next: 'f01' },
    ],
  },
  e08: {
    id: 'e08',
    chapter: 5,
    title: '江湖夜雨',
    text:
      '你带着诏书回到华山。三十六派等你给新盟约画押，席上已有人教你把粮案写成「边事已结」。雨里，苏挽把一张照夜渡的舵工名帖递来。人也好，一纸封诏也好，谁该在这次决定里先被听见，由你定。',
    choices: [
      { label: '「江湖自有江湖的规矩。」', effects: { chivalry: 8 }, next: 'end-judge' },
      { label: '「我守过一回，够了。」', effects: { wit: 3 }, next: 'end-hermit' },
      { label: '「规矩由我来定。」', effects: { chivalry: -4, qi: 4 }, next: 'end-lord' },
      { label: '循着粮船的线索去照夜渡', next: 'f01' },
    ],
  },
};

/** 节点 → 场景 */
export const CHAPTER5_SCENES: Record<string, string> = {
  e01: 'huashan',
  e02: 'peak',
  e03: 'mist',
  e03b: 'mist',
  e04: 'hanyang',
  e05: 'dungeon',
  e05b: 'inn',
  e06: 'dungeon',
  e06b: 'dungeon',
  e07: 'ferry',
  e08: 'huashan',
};
