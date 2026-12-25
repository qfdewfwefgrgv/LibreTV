import type { DoubanItem } from './types';
import { fetchUpstream, getCache, setCache } from './fetch-utils';

/**
 * 豆瓣推荐数据获取（服务端直连，带内存缓存与降级链）。
 * - 常规主页标签（热门/最新/日本动画/综艺/纪录片等）走 `j/search_subjects`；
 * - 细分题材标签（科幻/动作/悬疑/喜剧/爱情/恐怖/奇幻等）走 `j/new_search_subjects`（`j/search_subjects` 对这类题材返回空），
 *   并在异常时兜底到 `j/chart/top_list` 类型榜。
 */

const DOUBAN_API = 'https://movie.douban.com/j/search_subjects';
const DOUBAN_GENRE_API = 'https://movie.douban.com/j/new_search_subjects';
const DOUBAN_CHART_API = 'https://movie.douban.com/j/chart/top_list';
const CACHE_TTL = 10 * 60 * 1000;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

/** 豆瓣类型榜 ID 映射，作为 new_search_subjects 兜底 */
const GENRE_CHART_TYPE: Record<string, number> = {
  科幻: 17,
  动作: 5,
  喜剧: 24,
  悬疑: 10,
  爱情: 13,
  恐怖: 20,
  奇幻: 16,
  战争: 22,
  犯罪: 3,
  剧情: 11,
  冒险: 15,
  惊悚: 19,
  武侠: 29,
};

interface DoubanRawSubject {
  id: string;
  title: string;
  cover?: string;
  cover_url?: string;
  rate?: string;
  score?: string;
  url?: string;
}

function fallbackProxies(): string[] {
  const proxies: string[] = [];
  if (process.env.FALLBACK_CORS_PROXY) proxies.push(process.env.FALLBACK_CORS_PROXY);
  return proxies;
}

async function fetchJsonWithFallback(target: string): Promise<unknown> {
  try {
    const res = await fetchUpstream(target, {
      timeoutMs: 8000,
      headers: { 'User-Agent': UA, Referer: 'https://movie.douban.com/', Accept: 'application/json' },
    });
    if (res.ok) return await res.json();
  } catch {
    // 忽略，走降级
  }
  for (const proxy of fallbackProxies()) {
    try {
      const res = await fetchUpstream(proxy + encodeURIComponent(target), {
        timeoutMs: 8000,
        headers: { Accept: 'application/json' },
      });
      if (res.ok) return await res.json();
    } catch {
      // 继续尝试下一个
    }
  }
  return null;
}

function normalizeSubjects(raw: DoubanRawSubject[], type: 'movie' | 'tv', limit: number): DoubanItem[] {
  return raw.slice(0, limit).map((s) => {
    const rate = s.rate || s.score || '';
    return {
      id: String(s.id),
      title: s.title,
      cover: s.cover || s.cover_url || '',
      rating: rate && rate !== '0' ? rate : undefined,
      isTv: type === 'tv',
    };
  });
}

export async function fetchDoubanRecommend(
  type: 'movie' | 'tv',
  tag: string,
  pageStart: number,
  pageSize: number
): Promise<DoubanItem[]> {
  const cacheKey = `douban:${type}:${tag}:${pageStart}:${pageSize}`;
  const cached = getCache<DoubanItem[]>(cacheKey);
  if (cached) return cached;

  let items: DoubanItem[] | undefined;

  if (tag in GENRE_CHART_TYPE) {
    // 1) 优先取近期热门该题材（new_search_subjects）
    const groupTag = type === 'tv' ? '电视剧' : '电影';
    const genreUrl = `${DOUBAN_GENRE_API}?sort=U&range=5,10&tags=${encodeURIComponent(groupTag)}&genres=${encodeURIComponent(tag)}&start=${pageStart}`;
    const genreJson = (await fetchJsonWithFallback(genreUrl)) as { data?: DoubanRawSubject[] } | null;
    if (Array.isArray(genreJson?.data) && genreJson.data.length > 0) {
      items = normalizeSubjects(genreJson.data, type, pageSize);
    } else {
      // 2) 兜底：高分类型榜
      const chartId = GENRE_CHART_TYPE[tag];
      const chartUrl = `${DOUBAN_CHART_API}?type=${chartId}&interval_id=100:90&action=&start=${pageStart}&limit=${pageSize}`;
      const chartJson = await fetchJsonWithFallback(chartUrl);
      if (Array.isArray(chartJson) && chartJson.length > 0) {
        items = normalizeSubjects(chartJson as DoubanRawSubject[], type, pageSize);
      }
    }
  } else {
    const target = `${DOUBAN_API}?type=${type}&tag=${encodeURIComponent(tag)}&sort=recommend&page_limit=${pageSize}&page_start=${pageStart}`;
    const json = (await fetchJsonWithFallback(target)) as { subjects?: DoubanRawSubject[] } | null;
    if (Array.isArray(json?.subjects)) {
      items = normalizeSubjects(json.subjects, type, pageSize);
    }
  }

  if (!items) throw new Error('豆瓣推荐获取失败');

  setCache(cacheKey, items, CACHE_TTL);
  return items;
}
