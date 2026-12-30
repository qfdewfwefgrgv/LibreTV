import { normalizeTitle } from './cms-parser';
import type { SearchResultItem } from './types';

/**
 * 搜索结果排序与年代/短剧筛选（纯函数，服务端与前端共用）。
 *
 * 目标：
 * 1. 搜索如「哪吒」时，优先展示近期热门院线电影/正剧（如 2025《哪吒之魔童闹海》），
 *    而不是按拼音或把 1974/1983 老片、微短剧、幕后花絮排在最前；
 * 2. 默认过滤 2010 年以前的老片（80/90/00 年代及更早）与微短剧，同时支持一键切换全部年代，
 *    且当用户显式搜索年份/经典或过滤后无结果时自动放开，不出现误清空。
 */

export type SearchEraFilter = 'recent15' | 'recent5' | 'all';

/** 默认年代下限：过滤 80/90/00 年代老片 */
export const DEFAULT_MIN_YEAR = 2010;

/** 明显的微短剧 / 衍生花絮分类关键字 */
const SHORT_DRAMA_TYPE_RE =
  /短剧|爽剧|微短剧|微电影|女频恋爱|反转爽剧|脑洞悬疑|年代穿越|古装仙侠|现代都市|擦边|预告片|花絮|解说|影视解说/;

/** 标题里的非正片/花絮/解说/典型微短剧标点特征 */
const JUNK_TITLE_RE =
  /幕后纪录片|纪录片花絮|预告片?|先导片|花絮|彩蛋|解说|速看|抢先看|剪辑|特辑/;

/** 备注里的低清枪版/预告特征 */
const LOW_QUALITY_REMARKS_RE = /抢先|枪版|TC|TS|CAM|预告/i;

/** 提取 4 位有效年份（1900..2099） */
export function parseVodYear(year?: string): number | null {
  if (!year) return null;
  const match = /(19\d{2}|20\d{2})/.exec(year);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n >= 1900 && n <= 2099 ? n : null;
}

/** 判断单条结果是否属于微短剧（不含正规长剧/院线电影） */
export function isShortDramaItem(item: Pick<SearchResultItem, 'typeName' | 'name' | 'remarks'>): boolean {
  const typeName = item.typeName || '';
  if (SHORT_DRAMA_TYPE_RE.test(typeName)) return true;
  // 典型微短剧命名：带感叹号的爽文标题且集数备注为「全集完结 / 第41-70集完结」等
  const name = item.name || '';
  const remarks = item.remarks || '';
  if (/[！!]/.test(name) && /全集|第\d+-\d+集|完结/.test(remarks) && !/电影|动漫|动画/.test(typeName)) {
    return true;
  }
  return false;
}

/** 判断是否为幕后纪录片/花絮/预告/枪版等非主流正片 */
export function isDerivativeOrLowQuality(item: Pick<SearchResultItem, 'typeName' | 'name' | 'remarks'>): boolean {
  const name = item.name || '';
  const typeName = item.typeName || '';
  const remarks = item.remarks || '';
  if (JUNK_TITLE_RE.test(name) || /预告|花絮|解说/.test(typeName)) return true;
  if (LOW_QUALITY_REMARKS_RE.test(remarks)) return true;
  return false;
}

/** 判断用户搜索词是否明确指定了老年代（如「1999」「80年代」「经典」「老版」） */
export function queryRequestsClassicEra(wd: string): boolean {
  const q = (wd || '').trim();
  if (!q) return false;
  const yearMatch = /(19\d{2}|200\d)/.exec(q);
  if (yearMatch) return true;
  return /(?:[56789]0|00)年代|老版|旧版|经典版|怀旧/.test(q);
}

/** 判断用户搜索词是否明确在找短剧 */
export function queryRequestsShortDrama(wd: string): boolean {
  return /短剧|爽剧|微短剧/.test((wd || '').trim());
}

function groupPopularityKey(item: Pick<SearchResultItem, 'name' | 'year'>): string {
  return `${normalizeTitle(item.name || '')}|${parseVodYear(item.year) ?? ''}`;
}

/**
 * 为单条结果计算排序分（越大越靠前）。
 * 综合考虑：是否正片 > 年代新旧 > 跨源热度 > 标题匹配度。
 */
export function scoreSearchItem(
  item: SearchResultItem,
  wd: string,
  sourceCount: number,
  nowYear = new Date().getFullYear()
): number {
  const exactWd = normalizeTitle(wd);
  const normName = normalizeTitle(item.name || '');
  const year = parseVodYear(item.year);
  const isShort = isShortDramaItem(item);
  const isJunk = isDerivativeOrLowQuality(item);

  let score = 0;

  // 1. 类型优先级：正规电影/剧集/动漫 >> 衍生花絮 >> 微短剧
  if (!isShort && !isJunk) {
    score += 400;
  } else if (!isShort && isJunk) {
    score += 120;
  } else {
    score -= 220;
  }

  // 2. 年份新旧权重：最新热门院线/剧集显著优先，80/90/00 年代及更早明显降权
  if (year !== null) {
    const clamped = Math.min(year, nowYear + 1);
    if (clamped >= nowYear - 1) score += 260;
    else if (clamped >= nowYear - 3) score += 220;
    else if (clamped >= 2018) score += 175;
    else if (clamped >= DEFAULT_MIN_YEAR) score += 120;
    else if (clamped >= 2000) score -= 120;
    else if (clamped >= 1980) score -= 240;
    else score -= 320;
    // 同年代内越新越靠前（每年 +3 分微调）
    score += (clamped - 2000) * 3;
  } else {
    // 缺年份的中性分（不影响单测或无年份的正常条目）
    score += 60;
  }

  // 3. 跨源收录数：被越多采集站同时收录，说明越热门主流
  score += Math.min(sourceCount, 8) * 35;

  // 4. 标题相关性：精确命中 > 前缀命中 > 包含命中
  if (exactWd && normName === exactWd) {
    // 近期或无年份的精确命中置顶；2010 年以前的老片精确命中不压过新片热作
    if (year === null || year >= DEFAULT_MIN_YEAR) {
      score += 260;
    } else {
      score += 40;
    }
  } else if (exactWd && normName.startsWith(exactWd)) {
    score += 90;
  } else if (exactWd && normName.includes(exactWd)) {
    score += 30;
  }

  // 5. 标题长度惩罚：过长标题（常见于低质网大/微短剧）略降权
  if (normName.length > 14) {
    score -= Math.min(40, (normName.length - 14) * 3);
  }

  return score;
}

/**
 * 对搜索结果列表按综合热度/年代/相关性降序排序（返回新数组，不修改原数组）。
 */
export function rankSearchResults(
  items: SearchResultItem[],
  wd: string,
  nowYear = new Date().getFullYear()
): SearchResultItem[] {
  if (items.length <= 1) return [...items];

  // 统计每部影片（同名+同年份）在多少个不同点播源中出现
  const sourceSets = new Map<string, Set<string>>();
  for (const item of items) {
    const key = groupPopularityKey(item);
    let set = sourceSets.get(key);
    if (!set) {
      set = new Set<string>();
      sourceSets.set(key, set);
    }
    set.add(item.sourceKey);
  }

  const scored = items.map((item) => {
    const count = sourceSets.get(groupPopularityKey(item))?.size ?? 1;
    return {
      item,
      score: scoreSearchItem(item, wd, count, nowYear),
      year: parseVodYear(item.year) ?? 0,
      count,
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.year !== a.year) return b.year - a.year;
    if (b.count !== a.count) return b.count - a.count;
    const nameCompare = (a.item.name || '').localeCompare(b.item.name || '', 'zh-Hans-CN');
    if (nameCompare !== 0) return nameCompare;
    return (a.item.sourceName || '').localeCompare(b.item.sourceName || '', 'zh-Hans-CN');
  });

  return scored.map((entry) => entry.item);
}

export interface SearchFilterableGroup {
  name: string;
  year?: string;
  typeName?: string;
  remarks?: string;
  items: SearchResultItem[];
}

export interface SearchFilterResult<T extends SearchFilterableGroup> {
  filtered: T[];
  hiddenOldCount: number;
  hiddenShortCount: number;
  autoRelaxedEra: boolean;
  autoRelaxedShort: boolean;
}

/** 判断聚合卡片是否全为微短剧 */
export function isShortDramaGroup(group: SearchFilterableGroup): boolean {
  if (group.items.length === 0) return isShortDramaItem(group);
  return group.items.every((item) => isShortDramaItem(item));
}

/**
 * 按年代与微短剧筛选聚合后的搜索卡片：
 * - `recent15`: 默认隐藏 2010 年以前（80/90/00 年代及更早）的老片
 * - `recent5`: 仅保留近 5 年（nowYear - 4 起）
 * - `all`: 保留全部年代
 * 若筛选后结果为空（例如用户搜的本身就是 90 年代经典老片或某部短剧），自动放宽对应条件，避免空屏。
 */
export function filterSearchGroups<T extends SearchFilterableGroup>(
  groups: T[],
  options: {
    wd: string;
    era: SearchEraFilter;
    hideShortDrama: boolean;
    nowYear?: number;
  }
): SearchFilterResult<T> {
  const nowYear = options.nowYear ?? new Date().getFullYear();
  const minYear =
    options.era === 'recent5'
      ? nowYear - 4
      : options.era === 'recent15'
        ? DEFAULT_MIN_YEAR
        : null;

  const allowEraBypass = options.era === 'recent15' && queryRequestsClassicEra(options.wd);
  const effectiveMinYear = allowEraBypass ? null : minYear;

  const allowShortBypass = options.hideShortDrama && queryRequestsShortDrama(options.wd);
  const effectiveHideShort = options.hideShortDrama && !allowShortBypass;

  const passesEra = (g: T) => {
    if (effectiveMinYear === null) return true;
    const y = parseVodYear(g.year);
    // 缺年份的条目保留（不能误杀），有明确旧年份的才过滤
    if (y === null) return true;
    return y >= effectiveMinYear;
  };

  const passesShort = (g: T) => {
    if (!effectiveHideShort) return true;
    return !isShortDramaGroup(g);
  };

  let afterEra = groups.filter(passesEra);
  let autoRelaxedEra = false;
  if (afterEra.length === 0 && groups.length > 0 && effectiveMinYear !== null) {
    afterEra = groups;
    autoRelaxedEra = true;
  }
  const hiddenOldCount = groups.length - afterEra.length;

  let afterShort = afterEra.filter(passesShort);
  let autoRelaxedShort = false;
  if (afterShort.length === 0 && afterEra.length > 0 && effectiveHideShort) {
    afterShort = afterEra;
    autoRelaxedShort = true;
  }
  const hiddenShortCount = afterEra.length - afterShort.length;

  return {
    filtered: afterShort,
    hiddenOldCount,
    hiddenShortCount,
    autoRelaxedEra,
    autoRelaxedShort,
  };
}
