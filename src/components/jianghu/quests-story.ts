/**
 * 剧情联动的五条任务链（第七阶段核心）
 * 设计原则：每一环都必须调用现有生活技能动作，不新增孤立菜单。
 *   gather / mine / explore → 采药、采矿或打探
 *   brew / forge → 成功炼丹或完成锻造
 *   fight    → 战斗（复用 startBattle）
 *   deliver  → 交任务（复用交还逻辑）
 *   talk     → 对话（复用 enter 节点）
 */
import type { QuestDef } from './quests-ext';

export const STORY_QUESTS: QuestDef[] = [
  {
    id: 'q-shandao',
    title: '山道救孤',
    kind: '链式',
    scene: 'stronghold',
    minLevel: 2,
    tag: '同伴招募',
    enemy: '山贼头目',
    difficulty: 9,
    desc:
      '洛阳城外的山道上，一名青衣人被困在乱石间，身上插着两支断箭还撑着不肯倒。围攻她的山贼说，这人不该管闲事。',
    steps: [
      { id: 'fight', hint: '出手击退围攻的山贼（触发战斗）', action: 'fight' },
      { id: 'escort', hint: '把伤者护送回洛阳（触发交付）', action: 'deliver' },
    ],
    reward: { exp: 90, silver: 40, contribution: 5, items: ['金创药'] },
  },
  {
    id: 'q-sevenleaf',
    title: '救命的七叶草',
    kind: '链式',
    scene: 'valley',
    minLevel: 3,
    tag: '采药 · 炼丹',
    desc:
      '洛阳城西的老者得了奇症，寻常汤药压不住。城外山林深处有一味七叶草，据说生在毒蛇盘踞的湿石旁。采回来还不够——得按老药师的法子炼成解毒丹。',
    steps: [
      { id: 'gather', hint: '在城中或悬赏里采药一次', action: 'gather' },
      { id: 'brew', hint: '在行囊里成功炼丹一次，完成老药师交代的炮制', action: 'brew' },
      { id: 'deliver', hint: '把试药结果带回药铺，交给老者', action: 'deliver' },
    ],
    reward: { exp: 120, silver: 60, contribution: 10, items: ['金创药', '草药'] },
  },
  {
    id: 'q-smithwish',
    title: '铁匠的遗愿',
    kind: '链式',
    scene: 'hanyang',
    minLevel: 4,
    tag: '采矿 · 锻造',
    desc:
      '洛阳铁匠铺的老师傅手抖了，炉子已经三个月没开。他说年轻时答应过一个人，要替他打一把剑——矿石得自己去山里挖。',
    steps: [
      { id: 'mine', hint: '在城中采矿，或打探时获得矿石', action: 'mine' },
      { id: 'forge', hint: '在行囊里消耗矿石与银两锻造一次', action: 'forge' },
      { id: 'give', hint: '把打好的剑交给老师傅', action: 'deliver' },
    ],
    reward: { exp: 150, silver: 80, contribution: 10, items: ['精铁剑'] },
  },
  {
    id: 'q-lostinner',
    title: '失传的内功',
    kind: '链式',
    scene: 'wudang',
    minLevel: 8,
    tag: '探索 · 解谜',
    enemy: '青城弟子',
    difficulty: 28,
    desc:
      '武当后山有一处塌了半边的石洞，洞口的苔痕是新的。老道人说，二十年前有人带着半卷心法进去，再没出来。',
    steps: [
      { id: 'seek', hint: '在悬赏的场景探索里选择「打探」寻找残卷线索', action: 'explore' },
      { id: 'guard', hint: '击退守在洞底的旧人（触发战斗）', action: 'fight' },
      { id: 'report', hint: '带着残卷回武当复命', action: 'deliver' },
    ],
    reward: { exp: 200, silver: 40, contribution: 30 },
  },
  {
    id: 'q-herbvalley',
    title: '药王谷秘闻',
    kind: '链式',
    scene: 'valley',
    minLevel: 5,
    tag: '采集 · 调查',
    desc:
      '药王谷的篱笆外多了几道车辙，药圃却少了两垄。谷中老仆不肯说，只让你自己去后山看看那些被踩倒的草。',
    steps: [
      { id: 'trace', hint: '在悬赏的场景探索里选择「打探」调查车辙', action: 'explore' },
      { id: 'brew', hint: '在行囊里成功炼丹一次，化验残留的药渣', action: 'brew' },
      { id: 'ask', hint: '拿丹去找谷中老仆问话', action: 'talk' },
    ],
    reward: { exp: 160, silver: 50, items: ['草药', '草药', '金创药'] },
  },
  {
    id: 'q-coldiron',
    title: '寒铁矿脉',
    kind: '链式',
    scene: 'taishan',
    minLevel: 6,
    tag: '探索 · Boss',
    enemy: '铁拳门主',
    difficulty: 22,
    desc:
      '泰山北麓的雪线以上，岩缝里泛着青白的光。当地猎户说那不是冰，是寒铁——只是守在那儿的家伙，不是人。',
    steps: [
      { id: 'climb', hint: '在悬赏的场景探索里选择「打探」寻找矿脉入口', action: 'explore' },
      { id: 'beast', hint: '击退盘踞矿脉的守卫（触发战斗）', action: 'fight' },
      { id: 'smelt', hint: '在行囊里消耗矿石与银两锻造一次', action: 'forge' },
    ],
    reward: { exp: 180, silver: 70, contribution: 15, items: ['矿石', '矿石'] },
  },
];
