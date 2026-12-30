import { CHAPTER4_NODES } from './story-ch4';
import { CHAPTER5_NODES } from './story-ch5';
import { CHAPTER6_NODES } from './story-ch6';
import type { EndingKey, StoryFlag, StoryNode } from './story-types';

export const NODES: Record<string, StoryNode> = {
  // ───────────────── 第一章 · 初入江湖 ─────────────────
  'o-noble': {
    id: 'o-noble', chapter: 1, title: '洛阳残雪',
    text: '洛阳三月，残雪未消。你是「镇远刀」沈家的后人。顾长风踏雪来访，把一页从废井里捞出的残账放到桌上。纸上列着五户领过赈粮的人家，其中一户是他亲手埋的。页脚那枚三齿渡印，还能辨出一齿。顾长风说：「当年押着原册的黑木匣，昨夜在黑风岭露了面。你若想知道父亲为何没回来，就来见我。」',
    choices: [
      { label: '提刀随行，不问缘由', effects: { chivalry: 5, qi: 3 }, next: 'a01' },
      { label: '先祭父亲，再问江湖', effects: { wit: 4, hp: 4 }, next: 'a01' },
      { label: '婉拒同行，独自去灯市打听', effects: { chivalry: -4, silver: 15 }, next: 'a04' },
    ],
  },
  'o-orphan': {
    id: 'o-orphan', chapter: 1, title: '青牛村雪',
    text: '青牛村的雪压塌了半间茅屋。养你长大的猎户张伯从梁上取下一张领粮条。你记得去年的粥里几乎没有米，条上却写着全村已领齐，下面压着一枚三齿渡印。「去洛阳找顾长风，」张伯咳了一阵才说，「告诉他，青牛村还活着的人，都没按过这个印。」',
    choices: [
      { label: '先背张伯去镇上求医，再赶路', effects: { chivalry: 7, silver: -5, hp: -4 }, next: 'a01' },
      { label: '留三日，替他劈满一院柴', effects: { hp: 6, wit: 3 }, next: 'a01' },
      { label: '连夜上路，不做停留', effects: { qi: 5, hp: -3 }, next: 'a02' },
    ],
  },
  'o-escort': {
    id: 'o-escort', chapter: 1, title: '威远镖旗',
    text: '你在威远镖局走了七年镖。这一趟，一个女人付了押金，托你们将黑木匣送到洛阳，按三齿渡印认接货人。行到黑风岭，劫匪放过了装银的马，割断绑绳抢走了木匣。镖头中箭倒在乱石间，还指着劫匪撤走的方向：「认住他们的旗，别往死路上追。」',
    choices: [
      { label: '带上赔镖的银子，绕路追匣', effects: { silver: 20, chivalry: -2 }, next: 'a03' },
      { label: '回身救镖头', effects: { hp: -12, chivalry: 9 }, next: 'a03' },
      { label: '舍了这趟镖，先保住性命', effects: { chivalry: -9, silver: -15 }, next: 'a02' },
    ],
  },
  a01: {
    id: 'a01', chapter: 1, title: '破庙夜雨',
    text: '破庙里坐着个灰衣人，篝火照得他袖口的三齿纹忽明忽暗。你问那是什么门派的记号，他摇头，把袖子翻过来：「从前跑赈粮的船在袖口缝这个，看错旗，粮就送错渡。」他叫你到了洛阳先别向官府问，去灯市听棋。转眼雨小了，老者已经背起那柄没有鞘的剑。',
    choices: [
      { label: '拱手请教江湖规矩', effects: { wit: 5, qi: 2 }, next: 'a04' },
      { label: '递上干粮，同坐一夜', effects: { chivalry: 5, silver: -3 }, next: 'a04' },
      { label: '按刀不语，退到门边', effects: { wit: 2, hp: 2 }, next: 'a06' },
    ],
  },
  a02: {
    id: 'a02', chapter: 1, title: '渡口风波',
    text: '洛水渡口风急，船家不肯开船。岸边几个泼皮围住一对母子，要抢那只旧包袱。围观的人不少，却都低着头，只听水声哗哗，像在替谁遮掩。',
    choices: [
      { label: '拔刀喝止，护那母子下船', effects: { chivalry: 7, hp: -6, silver: 10 }, next: 'a05' },
      { label: '掏钱替母子赎身', effects: { silver: -25, chivalry: 5 }, next: 'a05' },
      { label: '低头登船，只当未见', effects: { wit: 3, chivalry: -5 }, next: 'a04' },
    ],
  },
  a03: {
    id: 'a03', chapter: 1, title: '黑风寨探路',
    text: '黑风寨踞在断魂崖。两个山贼正掂量那只三齿渡印的黑匣，抱怨里头没有一点银子。堂里有人纠正他们：「谁让你们开匣的？接货的人只要里面一张纸。」你这才明白，对方在黑风岭封路，为的是那张能拿去对账的原件。',
    choices: [
      { label: '摸进去，先寻黑木匣', effects: { wit: 4, qi: 3 }, next: 'a07' },
      { label: '趁夜放火，引蛇出洞', effects: { hp: -8, chivalry: 3 }, next: 'a07' },
      { label: '退回山下，从长计议', effects: { wit: 5, silver: -5 }, next: 'a06' },
    ],
  },
  a04: {
    id: 'a04', chapter: 1, title: '灯市听棋',
    text: '洛阳灯市上，棋摊前落下一枚铜子。盲眼老翁听声辨位，叫旁人替他在棋盘左下画一个三齿纹：「渡口的印都差不多，唯独这个旧印左边断了一齿。有人用完封在匣里，有人却学着刻了个新的。」人群散了，你才听见他低声说出悦来客栈的名字。',
    choices: [
      { label: '坐下与老翁对弈一局', effects: { wit: 7, silver: -5 }, next: 'a06' },
      { label: '买串糖葫芦，听旁人闲话', effects: { hp: 3, wit: 2, silver: -3 }, next: 'a05' },
      { label: '不屑一顾，径直去客栈', effects: { chivalry: -2 }, next: 'a06' },
    ],
  },
  a05: {
    id: 'a05', chapter: 1, title: '白衣求救',
    text: '巷尾有个白衣女子，左肩中了暗器。她把一个青玉哨攥得很紧，像要用它叫谁，又怕叫错人。「我叫苏挽，」她问，「你也是来追黑木匣的？」她袖口缝着断了一齿的渡纹。巷口传来脚步，她把哨子递向你：「若愿帮忙，从后门走。哨响一声，我就知道是谁来接。」',
    choices: [
      { label: '替她拔钉裹伤', effects: { hp: -4, chivalry: 6, wit: 2, items: ['青玉哨'] }, remembers: 'su-trust', next: 'a06' },
      { label: '追问来历，再决定救不救', effects: { wit: 4, chivalry: -2 }, next: 'a06' },
      { label: '装作未见，绕道而行', effects: { chivalry: -6 }, next: 'a06' },
    ],
  },
  a06: {
    id: 'a06', chapter: 1, title: '悦来客栈',
    text: '悦来客栈的独臂客人把七枚铜钱在桌上排开，说自己是顾长风。「同一船粮，账上领了七回。」他每说一次便推开一枚铜钱，末了剩一枚在你面前，「黑风寨的人只管劫匣，真正出银子的还在江南。你若今夜进寨，先找原册。」',
    choices: [
      { label: '接住铜钱，坐到他那桌', effects: { qi: 4, wit: 3 }, next: 'a07' },
      { label: '只当没看见，上楼歇息', effects: { hp: 8, silver: -2 }, next: 'a07' },
      { label: '反手弹回，试探深浅', effects: { hp: -3, chivalry: 3 }, next: 'a07' },
    ],
  },
  a07: {
    id: 'a07', chapter: 1, title: '夜袭黑风寨',
    text: '寨主黑塔坐在火盆前分赃，脚边是黑木匣。运货的人催他天亮前交出一页账，尤其不能留下纸角的旧印。黑塔只问多给几两。你在廊下等到风铃替你盖过脚步；正门有人挡，后窗还开着一截。',
    choices: [
      { label: '破门而入，直取黑塔', combat: { enemy: '黑塔', difficulty: 40, win: 'a09', lose: 'a08', loseHp: 28 }, next: 'a09' },
      { label: '从后窗潜入，夺匣便走', effects: { wit: 4, qi: -4 }, next: 'a09' },
      { label: '在寨外放火，趁乱摸入', effects: { hp: -6, chivalry: 2 }, next: 'a09' },
      { label: '退去，改日再来', effects: { chivalry: -2 }, next: 'a06' },
    ],
  },
  a08: {
    id: 'a08', chapter: 1, title: '败走断魂崖',
    text: '你从崖下醒来，胸口像压着一块磨盘。断在手边的是你攀过的那截木栏，自己的兵刃还在。黑木匣仍在寨里，但接货的人已经催着出山。再追上去可能赶得及，也可能把自己留在崖下。',
    choices: [
      { label: '咬牙再上山，趁乱取匣', effects: { hp: -8, chivalry: 4 }, next: 'a09' },
      { label: '回洛阳养伤，再寻夺匣时机', effects: { hp: 10, silver: -10 }, next: 'a06' },
      { label: '就此离开洛阳', effects: { chivalry: -5 }, next: 'b01' },
    ],
  },
  a09: {
    id: 'a09', chapter: 1, title: '一鸣洛阳',
    text: '你终于开了匣。里面没有金银，只有赈粮原册和半页押运名单。原册左印少了一齿，另附的副账却三齿齐全。两册上有几个人已经死了许久，最近一批仍在代他们领粮。顾长风把其中一个地名指给你看：「燕子坞。接货的人要靠水路把这笔账做平。」',
    choices: [
      { label: '随顾长风南下', effects: { silver: 50 }, next: 'b01' },
      { label: '先开馆授徒，再赴江南', effects: { silver: 60, chivalry: 3, wit: 3 }, next: 'b02' },
      { label: '独自先行，不等旁人', effects: { qi: 5 }, next: 'b02' },
    ],
  },

  // ───────────────── 第二章 · 名动一方 ─────────────────
  b01: {
    id: 'b01', chapter: 2, title: '群雄帖',
    text: '江南雨一下便是三日。燕子坞挂出姑苏会盟的英雄帖，说血手堂劫了几条粮船。帖角另有一张未撕净的卸货票，署名苏挽，写有两条出事前就报了到的船号。围观的人只念大字上的「血手堂」，很少有人弯腰看那两行小字。',
    choices: [
      { label: '即刻赴会', effects: { wit: 3 }, next: 'b02' },
      { label: '先往药王谷求伤药', effects: { silver: -20, hp: 15 }, next: 'b03' },
      { label: '闭门谢客，静观其变', effects: { wit: 5, chivalry: -3 }, next: 'b04' },
    ],
  },
  b02: {
    id: 'b02', chapter: 2, title: '姑苏擂台',
    text: '姑苏擂台上，铁拳门主连赢七场。台下有人拨着算盘，盘的是各派要替会盟出多少人、出多少粮。门主朝你一抱拳：「咱们先说本事，再说账。」你若上台，定有人盯着胜负；若从台下过去，也还能追到昨夜停过的那只船。',
    choices: [
      { label: '上台一战', combat: { enemy: '铁拳门主', difficulty: 45, win: 'b04', lose: 'b02b', loseHp: 22 }, next: 'b04' },
      { label: '台下静观，记其破绽', effects: { wit: 6 }, next: 'b04' },
      { label: '转身离去，不愿争名', effects: { chivalry: 3 }, next: 'b05' },
    ],
  },
  b02b: {
    id: 'b02b', chapter: 2, title: '伤卧客栈',
    text: '你在客栈里卧了三日。外头都在传那两拳的故事，惟独没人再提会盟的粮账。苏挽托人送来伤药，以及一张被撤下的卸货票。票上也是那枚三齿印，她在边上写了三个字：「印是新的。」',
    choices: [
      { label: '服药养伤，再赴会盟', effects: { hp: 20, silver: -10 }, next: 'b04' },
      { label: '带伤起身，去寻血手堂', effects: { hp: -6, chivalry: 3 }, next: 'b05' },
      { label: '就此隐姓埋名，不问江湖', effects: { chivalry: -6 }, next: 'b04' },
    ],
  },
  b03: {
    id: 'b03', chapter: 2, title: '药王谷',
    text: '药王谷藏在雾里，满谷药香。谷主是个白发婆婆，正晒一株通体血红的还魂草。她头也不抬：「求药者，先答我一句：救人一命，与杀一人，哪个更重？」',
    choices: [
      { label: '答「救人更重」', effects: { chivalry: 6, hp: 18 }, next: 'b04' },
      { label: '答「看该不该救」', effects: { wit: 6, hp: 8, items: ['还魂草'] }, next: 'b04' },
      { label: '不答，放下银子便走', effects: { silver: -20, hp: 10, chivalry: -2 }, next: 'b04' },
    ],
  },
  b04: {
    id: 'b04', chapter: 2, title: '雾中伏杀',
    text: '你沿药王谷外的山道追查卸货的人。雾里忽然响起铃声，几名蒙面人把路一拦。为首者袖口是血手纹，脱口问的却是沈家的押运名册：「账往哪送了？」你刚看见他腕上也系着船帮的绳结，他已拔刀。',
    choices: [
      { label: '拔刀迎战', combat: { enemy: '血手堂杀手', difficulty: 48, win: 'b06', lose: 'b04b', loseHp: 25 }, next: 'b06' },
      { label: '退入药林，借雾周旋', effects: { wit: 4, hp: -8 }, next: 'b06' },
      { label: '亮出顾长风的名号', effects: { chivalry: -2 }, next: 'b05' },
    ],
  },
  b04b: {
    id: 'b04b', chapter: 2, title: '昏迷三日',
    text: '你醒来时，伤口已被草草包扎。救你的是个采药少年，他说在雾里捡到你时，血把半边衣服都浸透了。血手堂的铃声还在山那边响，一声比一声近。',
    choices: [
      { label: '谢过少年，连夜赶路', effects: { hp: 12, silver: -8 }, next: 'b06' },
      { label: '留下替他采药三日', effects: { chivalry: 5, hp: 20 }, next: 'b06' },
      { label: '独自追进雾里', effects: { qi: 4, hp: -5 }, next: 'b05' },
    ],
  },
  b05: {
    id: 'b05', chapter: 2, title: '血手堂',
    text: '血手堂石室里，堂主递来一盏酒，说沈家当年送过一张抄家的名单，他家只剩他一个。他承认拦过粮船，却不肯说从哪一批起开始转卖。「你哪怕不同我喝这杯，」他把名单推到烛边，「也该知道正道有人认得这些名字。」',
    choices: [
      { label: '摔杯，怒骂', effects: { hp: -12, chivalry: 8 }, next: 'b07' },
      { label: '假意应承，伺机脱身', effects: { wit: 6, chivalry: -5 }, next: 'b07' },
      { label: '饮下此酒，先活下来', effects: { chivalry: -15, qi: 10 }, next: 'b08' },
    ],
  },
  b06: {
    id: 'b06', chapter: 2, title: '河畔问匣',
    text: '会盟前夜，你在河边找到一个补伞的白衣女子。她叫苏挽。你问她为何追着木匣不放，她把一张旧发粮单折成四折：「我爹签过一张假账。他到死都没说谁让签的。我把原册装进黑木匣，托威远镖局送回洛阳。匣子后来到了哪儿？你只管把知道的告诉我。」',
    choices: [
      { label: '若在便交还，如实相告', effects: { chivalry: 7, wit: 3 }, remembers: 'su-trust', next: 'b07' },
      { label: '追问匣中究竟何物', effects: { wit: 5 }, next: 'b07' },
      { label: '含糊其辞，暂且瞒下线索', effects: { chivalry: -6 }, next: 'b07' },
    ],
  },
  b07: {
    id: 'b07', chapter: 2, title: '长街血战',
    text: '会盟刚开始，持血手旗的人已抢到长街。也有人趁乱扑向卸货棚，要烧掉码头收存的票据。街尾一顶黑轿停下来。苏挽把一包抄好的名单抛给你，反身挡住一枚暗器：「票可以再抄，活着能认印的人却要先走。」',
    choices: [
      { label: '护住苏挽，死战不退', effects: { hp: -12, chivalry: 8, qi: 4 }, next: 'b08' },
      { label: '抱起苏挽，突围而去', effects: { hp: -6, chivalry: 5 }, next: 'b08' },
      { label: '挡在轿前，请群雄先走', effects: { hp: -10, chivalry: 9 }, next: 'b08' },
    ],
  },
  b08: {
    id: 'b08', chapter: 2, title: '剑冢',
    text: '顾长风把你引到剑冢。他从一把旧剑的鞘里抽出一张按了指印的押运单。剑叫镇远，沈家老镖头拿它作过抵押，换了几户人的命。顾长风说：「这剑可以拿，也可以留。先看看单上，谁在赈粮还没卸船那天就死了。」',
    choices: [
      { label: '运起内力，拔剑出冢', effects: { qi: 8, chivalry: 4, items: ['镇远剑'] }, next: 'b09' },
      { label: '先向剑冢三拜，再伸手', effects: { chivalry: 6, wit: 4, items: ['镇远剑'] }, next: 'b09' },
      { label: '不拔，转身就走', effects: { wit: 2, qi: 2 }, next: 'b09' },
    ],
  },
  b09: {
    id: 'b09', chapter: 2, title: '掌门遗托',
    text: '清虚真人伤重，仍撑着把名单看完。他记得雁荡总坛当年收留过名册上几个无处可去的人，也记得会盟诸派里有人签过空白领粮条。「去见殷无咎，带回活口。」他把盟主令放在枕边，「要不要执这块令，你自己决定。」',
    choices: [
      { label: '接令，召集群雄', effects: { chivalry: 5, silver: 60, items: ['盟主令'] }, next: 'c01' },
      { label: '推辞不受，只愿独行', effects: { wit: 5, qi: 5 }, next: 'c01' },
      { label: '把令牌交给苏挽保管', effects: { chivalry: 3 }, next: 'c01' },
    ],
  },

  // ───────────────── 第三章 · 风云际会 ─────────────────
  c01: {
    id: 'c01', chapter: 3, title: '雁荡会盟',
    text: '雁荡山下，盟旗一字排开。有人要上山捉殷无咎，有人只想取回自己签过的回单。苏挽把抄件交给两处人马分开保管。你若今夜攻山，山腰守候的人得知道，救回证人和拿下一面旗并不是同一回事。',
    choices: [
      { label: '率众攻山', effects: { chivalry: 4, silver: -30 }, next: 'c02' },
      { label: '只带苏挽，轻装上山', effects: { wit: 5 }, next: 'c02' },
      { label: '先派探子，摸清虚实', effects: { silver: -20, wit: 6 }, next: 'c02' },
    ],
  },
  c02: {
    id: 'c02', chapter: 3, title: '总坛之下',
    text: '总坛石阶刻着名字，有些与江南的领粮册一字不差。殷无咎坐在阶顶：「册上说他们领过粮。你问问埋在阶下的人吃过没有？」他抬手让看门的散开。你想再问，有一个刻得最新的名字，恰是血手堂的人自己添上去的。',
    choices: [
      { label: '拔刀，不问废话', effects: { qi: 4 }, next: 'c03' },
      { label: '问他与沈家的旧怨', effects: { wit: 6 }, next: 'c03' },
      { label: '环顾四周，先寻退路', effects: { wit: 4, hp: 6 }, next: 'c03' },
    ],
  },
  c03: {
    id: 'c03', chapter: 3, title: '教主之邀',
    text: '殷无咎承认，当年是名册逼他收留逃亡的人；后来他也拿粮控制依附他的村寨。「沈家有人冒名，有人拦过，」他说，「我已经不分了。你若同我联手，往后的粮走哪一条水路，只消我们两个点头。」苏挽的话又浮上来：先弄清谁还活着。',
    choices: [
      { label: '摔碎酒杯，拔刀相向', effects: { chivalry: 8 }, next: 'c05' },
      { label: '假意举杯，伺机一击', effects: { wit: 6, chivalry: -3 }, next: 'c04' },
      { label: '饮尽此酒，与他共谋', effects: { chivalry: -20, qi: 12, silver: 100 }, next: 'end-demon' },
    ],
  },
  c04: {
    id: 'c04', chapter: 3, title: '酒中之局',
    text: '你举杯未饮，苏挽自梁上跃下，一剑挑飞酒杯。酒液落地，青石滋滋作响。殷无咎抚掌大笑：「好一对痴男怨女。」殿外刀手已围了上来，退路只剩身后那扇窗。',
    choices: [
      { label: '与苏挽并肩杀出', effects: { hp: -10, chivalry: 6 }, next: 'c05' },
      { label: '让苏挽先走，独自断后', effects: { hp: -16, chivalry: 9 }, next: 'c05' },
      { label: '趁乱劫持殷无咎', effects: { wit: 6 }, next: 'c05' },
    ],
  },
  c05: {
    id: 'c05', chapter: 3, title: '绝顶决战',
    text: '绝顶风急。山腰传来两次短哨，抄下的名册已经送下山；总坛能不能把剩下的证人还回来，仍取决于眼前这把刀。殷无咎把后路让给他的手下，自己站到崖前。苏挽没有催你出招，只指了指他换手时按住的旧伤。',
    choices: [
      { label: '以命换命，硬撼三招', combat: { enemy: '殷无咎', difficulty: 72, win: 'c06', lose: 'c07', loseHp: 40 }, next: 'c06' },
      { label: '示弱诱敌，寻其破绽', combat: { enemy: '殷无咎', difficulty: 62, win: 'c06', lose: 'c07', loseHp: 30 }, next: 'c06' },
      { label: '掷刀认输，留得青山', effects: { chivalry: -6, hp: -10 }, next: 'c07' },
    ],
  },
  c06: {
    id: 'c06', chapter: 3, title: '云开见日',
    text: '殷无咎刀落，断旗压在他身上。追上来的各派只看见他从石阶滚了下去，没人下悬崖查到尸身。苏挽先叫人抬下几个还活着的，再把名单铺在你眼前：「这上头还有咱们的人。今日只赢一场，回去可还要一起把账对完？」',
    choices: [
      { label: '赴华山重议盟约，追查旧账', effects: { chivalry: 6 }, next: 'c08' },
      { label: '请群雄接手，归隐山林', next: 'end-hermit' },
      { label: '坐上魔教之位，收编其众', effects: { chivalry: -10 }, next: 'end-demon' },
    ],
  },
  c07: {
    id: 'c07', chapter: 3, title: '败局',
    text: '你退到半山，扶住松枝。殷无咎没有赶下来，只喊了一句：「山上的人等谁分下一船粮，就会替谁守旗。」你知道还有一条小路能离开，也知道绕回去必须撑过第二刀。这一回没人会替你选。',
    choices: [
      { label: '燃尽内力，最后一搏', effects: { hp: -15, qi: -10 }, combat: { enemy: '殷无咎', difficulty: 68, win: 'c06', lose: 'end-death', loseHp: 40 }, next: 'c06' },
      { label: '接受他的招揽，入魔教', effects: { chivalry: -25 }, next: 'end-demon' },
      { label: '弃刀下山，从此隐姓埋名', next: 'end-hermit' },
    ],
  },
  c08: {
    id: 'c08', chapter: 3, title: '华山论剑',
    text: '三月后，三十六派在华山重立三规：不欺弱，不助恶，不滥杀。有人要用盟主令压下江南旧账，省得牵连本门。苏挽把一页名册摊开，要求先让活着的人核对名字。你该当着众人的面回答，究竟谁能管这笔账。',
    choices: [
      { label: '「江湖不是一个人的江湖。」', effects: { chivalry: 8 }, remembers: 'shared-names', next: 'd01' },
      { label: '「刀在人在，规矩由我来定。」', effects: { chivalry: -4, qi: 4 }, next: 'd01' },
      { label: '「我志不在盟主。」', next: 'end-hermit' },
    ],
  },

  // ───────────────── 第四章 · 余烬 ─────────────────
  ...CHAPTER4_NODES,
  ...CHAPTER5_NODES,
  ...CHAPTER6_NODES,

  // ───────────────── 结局 ─────────────────
  'end-judge': {
    id: 'end-judge', chapter: 4, title: '华山之巅', ending: 'judge',
    text: '风停了。三十六派的旗帜在你身后一字排开，江湖等你给出最后一个答案。你握刀的手很稳，心里却浮起洛阳的雪、江南的雨，以及一路走来所有没有回头的地方。',
    choices: [],
  },
  'end-lord': {
    id: 'end-lord', chapter: 3, title: '武林盟主', ending: 'lord',
    text: '三十六派齐声唤你一声「盟主」。你把镇远刀插在华山石上，立下三条规矩：不欺弱，不助恶，不滥杀。江湖未必从此太平，但至少今夜，山巅的风是暖的。',
    choices: [],
  },
  'end-hermit': {
    id: 'end-hermit', chapter: 3, title: '归隐山林', ending: 'hermit',
    text: '你把盟主令放回清虚真人的灵前，转身下山。后来有人在江南见过一个撑伞的女子，和一个在渡口劈柴的汉子。说书人讲到这一节，总要添一句：不知他姓沈，还是姓什么。',
    choices: [],
  },
  'end-demon': {
    id: 'end-demon', chapter: 3, title: '堕入魔道', ending: 'demon',
    text: '你坐上总坛那张白骨椅，血手堂跪了一地。曾经的正道群雄成了刀下鬼，曾经的誓言成了酒后的笑话。江湖换了规矩，也换了主人；只是每逢雨夜，你仍会梦见洛阳那半座旧宅。',
    choices: [],
  },
  'end-death': {
    id: 'end-death', chapter: 3, title: '身死道消', ending: 'death',
    text: '刀落在石阶上，声音很轻。你想起青牛村的雪、洛阳的灯、江南的雨，想起那些本可以说出口却没说的话。江湖照旧热闹，只是从此再无人记得你的名字。',
    choices: [],
  },
};

const storyFlags: readonly StoryFlag[] = ['su-trust', 'shared-names', 'spared-yin'];
export type StoryProgress = { flags: StoryFlag[]; visited: string[] };

export function normalizeStoryProgress(input: unknown, currentNode: string): StoryProgress {
  const old = input && typeof input === 'object' ? input as Partial<StoryProgress> : {};
  const flags = storyFlags.filter((flag) => Array.isArray(old.flags) && old.flags.includes(flag));
  const visited = Array.isArray(old.visited)
    ? [...new Set(old.visited.filter((id) => typeof id === 'string' && Object.hasOwn(NODES, id)))]
    : [];
  if (Object.hasOwn(NODES, currentNode) && !visited.includes(currentNode)) visited.push(currentNode);
  return { flags, visited };
}

export function visitStoryNode(progress: StoryProgress, id: string): StoryProgress {
  if (!Object.hasOwn(NODES, id) || progress.visited.includes(id)) return progress;
  return { ...progress, visited: [...progress.visited, id] };
}

const originClosures: Record<string, string> = {
  noble: '从洛阳出来时，你想的是替沈家问一句话。如今这一问，连那些被写作领过粮的人也算在内。将来再有人问起沈家，你愿意从他们说起。',
  orphan: '从青牛村出来时，你只带着一张张伯收了一冬的领粮条。隔了这么远，你还认得它贴过门板后折出来的纹。',
  escort: '威远镖局说，人在匣在。如今匣早就空了，你才懂镖头为什么先把「人」字说在前头。',
};

export function originEpilogue(origin: string | null, ending: EndingKey): string {
  if (ending !== 'ferry' || !origin) return '';
  return originClosures[origin] ?? '';
}

export const STORY_TRAVEL_NODES = new Set(['a02', 'a04', 'b01', 'b03', 'c01', 'd02', 'e02']);

/** 主线历练与节点绑定，重走一段路不会重新领取。 */
const storyCheckpointExp: Record<string, number> = {
  a09: 110, b01: 45, b08: 120, c01: 140, c05: 120, d01: 165, d08: 200,
  e01: 220, e07: 250, f01: 220, f04: 230,
};

export function storyCheckpointExperience(progress: StoryProgress, id: string): number {
  if (progress.visited.includes(id) || !Object.hasOwn(storyCheckpointExp, id)) return 0;
  return storyCheckpointExp[id];
}
