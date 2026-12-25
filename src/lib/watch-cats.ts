'use client';

/**
 * 基于「观看时长百分比」的智能影片类型推荐引擎（本地 localStorage，不上传服务端）。
 *
 * 规则：
 * 1. 按观看进度分档计权：
 *    - < 30%：仅视为试看/路过，不触发强推荐（避免点错一部片把推荐全带偏）；
 *    - 30% ~ 49%：有效兴趣（触发该类型推荐，权重 1.0）；
 *    - 50% ~ 79%：高兴趣（强力推送该类型，权重 2.0）；
 *    - >= 80%：完整观看（最强偏好，权重 3.0）。
 * 2. 结合「近期新鲜度」动态切换：
 *    - 用户先看了某动漫超过 50% -> 首页「猜你喜欢」推送动漫；
 *    - 后续又看了某科幻片超过 30% / 50% -> 科幻立刻自动跃升为首要推荐，同时保留动漫作为可切换偏好标签。
 */

export type CategoryKey =
  | 'anime'
  | 'scifi'
  | 'action'
  | 'suspense'
  | 'comedy'
  | 'romance'
  | 'horror'
  | 'fantasy'
  | 'variety'
  | 'doc'
  | 'tv'
  | 'movie';

export interface CategoryTarget {
  key: CategoryKey;
  /** 豆瓣接口的分类维度 */
  type: 'movie' | 'tv';
  /** 豆瓣标签（支持主页标签与类型榜标签） */
  tag: string;
  /** 展示名 */
  label: string;
}

export interface RecommendedCategory extends CategoryTarget {
  /** 触发该推荐的代表影片名 */
  triggerTitle?: string;
  /** 该代表影片的观看百分比（0..100） */
  triggerPercent?: number;
  /** 综合推荐分 */
  score: number;
  /** 最近触发时间 */
  lastWatchedAt: number;
}

export interface WatchSignalEntry {
  id: string;
  title: string;
  category: CategoryKey;
  maxPercent: number;
  lastWatchedAt: number;
}

export const CATEGORY_TARGETS: Record<CategoryKey, CategoryTarget> = {
  anime: { key: 'anime', type: 'tv', tag: '日本动画', label: '动漫' },
  scifi: { key: 'scifi', type: 'movie', tag: '科幻', label: '科幻' },
  action: { key: 'action', type: 'movie', tag: '动作', label: '动作' },
  suspense: { key: 'suspense', type: 'movie', tag: '悬疑', label: '悬疑' },
  comedy: { key: 'comedy', type: 'movie', tag: '喜剧', label: '喜剧' },
  romance: { key: 'romance', type: 'movie', tag: '爱情', label: '爱情' },
  horror: { key: 'horror', type: 'movie', tag: '恐怖', label: '恐怖' },
  fantasy: { key: 'fantasy', type: 'movie', tag: '奇幻', label: '奇幻' },
  variety: { key: 'variety', type: 'tv', tag: '综艺', label: '综艺' },
  doc: { key: 'doc', type: 'tv', tag: '纪录片', label: '纪录片' },
  tv: { key: 'tv', type: 'tv', tag: '热门', label: '剧集' },
  movie: { key: 'movie', type: 'movie', tag: '热门', label: '电影' },
};

/** 触发类型推荐的最低观看百分比阈值 */
export const RECOMMEND_MIN_PERCENT = 30;
/** 高置信度强推荐阈值 */
export const RECOMMEND_STRONG_PERCENT = 50;

const STATS_KEY = 'libretv-cat-stats';
const SIGNALS_KEY = 'libretv-watch-signals-v2';
const MAX_SIGNALS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 从分类名 / 片名 / 简介推断细分影片类型：
 * 优先识别细分题材（动漫、科幻、悬疑、动作、喜剧、爱情、恐怖、奇幻、综艺、纪录片），
 * 匹配不到再回退到宽泛的剧集/电影。
 */
export function categoryFromText(typeName?: string, name?: string, desc?: string): CategoryKey | null {
  const primary = `${typeName ?? ''} ${name ?? ''}`;
  const full = `${primary} ${desc ?? ''}`;
  if (/(动漫|动画|番剧|日漫|国漫|新番|哪吒|海贼王|火影|柯南|鬼灭|进击的巨人|芙莉莲|咒术回战)/.test(primary)) {
    return 'anime';
  }
  if (/(科幻|赛博|星际|太空|机甲|未来世界|平行宇宙|时间穿越|外星|末日|三体|流浪地球|阿凡达|沙丘|黑客帝国)/.test(full)) {
    return 'scifi';
  }
  if (/(悬疑|推理|侦探|犯罪|破案|密室|烧脑|凶手)/.test(primary)) return 'suspense';
  if (/(恐怖|惊悚|丧尸|鬼片|灵异|生化)/.test(primary)) return 'horror';
  if (/(奇幻|魔幻|玄幻|仙侠|魔法|神魔)/.test(primary)) return 'fantasy';
  if (/(动作|武侠|功夫|枪战|战争|特工|格斗)/.test(primary)) return 'action';
  if (/(喜剧|搞笑|幽默|爆笑)/.test(primary)) return 'comedy';
  if (/(爱情|恋爱|言情|浪漫|甜宠)/.test(primary)) return 'romance';
  if (/(综艺|真人秀|脱口秀|访谈)/.test(primary)) return 'variety';
  if (/(纪录|纪实)/.test(primary)) return 'doc';
  if (/(连续剧|电视剧|国产剧|大陆剧|美剧|韩剧|日剧|港剧|英剧|台湾剧|海外剧|剧集)/.test(primary)) return 'tv';
  if (/(电影|影片|剧情片|剧场版)/.test(primary)) return 'movie';
  return null;
}

/** 按观看百分比计算单部影片的兴趣权重（<30% 不计入推荐触发） */
export function watchPercentWeight(percent: number): number {
  if (!Number.isFinite(percent) || percent < RECOMMEND_MIN_PERCENT) return 0;
  if (percent >= 80) return 3.0;
  if (percent >= RECOMMEND_STRONG_PERCENT) return 2.0;
  return 1.0;
}

function readLegacyStats(): Partial<Record<CategoryKey, number>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Record<CategoryKey, number>>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function readWatchSignals(): WatchSignalEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SIGNALS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WatchSignalEntry =>
        Boolean(
          item &&
            typeof item.id === 'string' &&
            typeof item.category === 'string' &&
            item.category in CATEGORY_TARGETS &&
            typeof item.maxPercent === 'number'
        )
    );
  } catch {
    return [];
  }
}

function writeWatchSignals(signals: WatchSignalEntry[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIGNALS_KEY, JSON.stringify(signals.slice(0, MAX_SIGNALS)));
    window.dispatchEvent(new CustomEvent('libretv:watch-category'));
  } catch {
    // localStorage 写满等异常忽略
  }
}

/** 兼容旧调用：点击详情页记轻度浏览（仅在完全没有 >=30% 进度记录时兜底） */
export function recordWatchCategory(key: CategoryKey) {
  if (typeof window === 'undefined') return;
  const stats = readLegacyStats();
  stats[key] = (stats[key] ?? 0) + 1;
  try {
    window.localStorage.setItem(STATS_KEY, JSON.stringify(stats));
    window.dispatchEvent(new CustomEvent('libretv:watch-category'));
  } catch {
    // ignore
  }
}

/**
 * 记录观看进度信号（在线播放 / 本地片库播放都会调用）：
 * - 同一部片只保留达到过的最高百分比，但每次超过 30% 时会刷新最近观看时间；
 * - 跨过 30% / 50% / 80% 档位或提升 >= 5% 时触发「猜你喜欢」实时更新。
 */
export function recordWatchProgressSignal(input: {
  id: string;
  title: string;
  category: CategoryKey | null;
  percent: number;
  now?: number;
}): boolean {
  if (typeof window === 'undefined' || !input.category || !input.id) return false;
  const clamped = Math.max(0, Math.min(100, Math.round(input.percent)));
  if (clamped < RECOMMEND_MIN_PERCENT) return false;

  const now = input.now ?? Date.now();
  const list = readWatchSignals();
  const idx = list.findIndex((s) => s.id === input.id);
  if (idx >= 0) {
    const prev = list[idx];
    const nextMax = Math.max(prev.maxPercent, clamped);
    const tierChanged = watchPercentWeight(nextMax) > watchPercentWeight(prev.maxPercent);
    const meaningfulAdvance = nextMax - prev.maxPercent >= 5;
    const staleTimestamp = now - prev.lastWatchedAt > 60_000;
    if (!tierChanged && !meaningfulAdvance && !staleTimestamp && prev.category === input.category) {
      return false;
    }
    list[idx] = {
      ...prev,
      title: input.title || prev.title,
      category: input.category,
      maxPercent: nextMax,
      lastWatchedAt: now,
    };
  } else {
    list.unshift({
      id: input.id,
      title: input.title,
      category: input.category,
      maxPercent: clamped,
      lastWatchedAt: now,
    });
  }

  list.sort((a, b) => b.lastWatchedAt - a.lastWatchedAt);
  writeWatchSignals(list);
  return true;
}

/**
 * 纯函数：根据观看进度信号计算推荐类型排序。
 * 设计要点：
 * - 只有观看 >= 30% 的记录才会进入进度推荐；
 * - 最近一部观看 >= 30% 的影片所属类型获得「近期优先加权」，确保：
 *   用户先看动漫 > 50% 时推动漫，后续又看了科幻 > 30% / 50% 时立刻切到优先推科幻，
 *   同时保留动漫在第二位方便切换。
 */
export function rankRecommendedCategories(
  signals: WatchSignalEntry[],
  now = Date.now(),
  limit = 4
): RecommendedCategory[] {
  const qualified = signals
    .filter((s) => s.maxPercent >= RECOMMEND_MIN_PERCENT && s.category in CATEGORY_TARGETS)
    .sort((a, b) => b.lastWatchedAt - a.lastWatchedAt);

  if (qualified.length === 0) return [];

  const newestCategory = qualified[0].category;
  const buckets = new Map<
    CategoryKey,
    {
      score: number;
      lastWatchedAt: number;
      triggerTitle: string;
      triggerPercent: number;
    }
  >();

  for (const sig of qualified) {
    const baseWeight = watchPercentWeight(sig.maxPercent);
    // 近期衰减：越近看的影片权重越高（半衰期约 7 天）
    const ageDays = Math.max(0, (now - sig.lastWatchedAt) / DAY_MS);
    const recency = 1 / (1 + ageDays / 7);
    const contribution = baseWeight * (0.4 + 0.6 * recency);

    const existing = buckets.get(sig.category);
    if (!existing) {
      buckets.set(sig.category, {
        score: contribution,
        lastWatchedAt: sig.lastWatchedAt,
        triggerTitle: sig.title,
        triggerPercent: sig.maxPercent,
      });
    } else {
      existing.score += contribution;
      if (sig.lastWatchedAt > existing.lastWatchedAt) {
        existing.lastWatchedAt = sig.lastWatchedAt;
        existing.triggerTitle = sig.title;
        existing.triggerPercent = sig.maxPercent;
      }
    }
  }

  // 最近一部达标影片（>=30%）的类别额外获得动态切换加权，让用户换看新题材时首页推荐立刻响应
  const newestBucket = buckets.get(newestCategory);
  if (newestBucket) {
    newestBucket.score += 2.5;
  }

  return [...buckets.entries()]
    .map(([key, bucket]) => ({
      ...CATEGORY_TARGETS[key],
      triggerTitle: bucket.triggerTitle,
      triggerPercent: bucket.triggerPercent,
      score: Number(bucket.score.toFixed(3)),
      lastWatchedAt: bucket.lastWatchedAt,
    }))
    .sort((a, b) => b.score - a.score || b.lastWatchedAt - a.lastWatchedAt)
    .slice(0, limit);
}

/** 获取按观看百分比算出的推荐分类列表（无进度达标记录时兼容旧版浏览统计兜底） */
export function recommendedCategories(limit = 4): RecommendedCategory[] {
  const ranked = rankRecommendedCategories(readWatchSignals(), Date.now(), limit);
  if (ranked.length > 0) return ranked;

  const legacy = readLegacyStats();
  const entries = (Object.keys(CATEGORY_TARGETS) as CategoryKey[])
    .map((key) => ({ key, count: legacy[key] ?? 0 }))
    .filter((e) => e.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);

  return entries.map((e) => ({
    ...CATEGORY_TARGETS[e.key],
    score: e.count,
    lastWatchedAt: 0,
  }));
}

/** 票数/得分最高的分类；没有记录返回 null */
export function topCategory(): RecommendedCategory | null {
  return recommendedCategories(1)[0] ?? null;
}

export function clearWatchCategories() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(STATS_KEY);
  window.localStorage.removeItem(SIGNALS_KEY);
  window.dispatchEvent(new CustomEvent('libretv:watch-category'));
}
