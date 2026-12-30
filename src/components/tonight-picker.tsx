'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/client-api';
import { useAppStore } from '@/lib/store';
import { recommendedCategories } from '@/lib/watch-cats';
import { readMemories, summarizeUserMemory } from '@/lib/user-memory';
import type { DoubanItem } from '@/lib/types';
import { cn } from '@/lib/utils';
import { SmartImage } from './smart-image';
import { Spinner } from './states';

type PickerMood = 'for_me' | 'movie' | 'tv' | 'anime' | 'hot';

interface PickerItem {
  id: string;
  title: string;
  cover?: string;
  rating?: string;
  reason: string;
  badge: string;
}

const MOODS: { id: PickerMood; label: string; emoji: string }[] = [
  { id: 'for_me', label: '猜我喜欢', emoji: '✨' },
  { id: 'movie', label: '高分电影', emoji: '🎬' },
  { id: 'tv', label: '热门剧集', emoji: '📺' },
  { id: 'anime', label: '今日新番', emoji: '🌸' },
  { id: 'hot', label: '口碑周榜', emoji: '🔥' },
];

/**
 * 「今晚看什么 · 片荒灵感盲盒」弹窗：
 * 结合个人记忆画像与实时豆瓣 / 追番 / 影视周榜数据，随机摇出不重复的高分好片，
 * 点「立即搜索开播」直接搜索多源播放。
 */
export function TonightPickerModal({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (title: string) => void;
}) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const [mood, setMood] = useState<PickerMood>('for_me');
  const [pool, setPool] = useState<PickerItem[]>([]);
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set());
  const [current, setCurrent] = useState<PickerItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [error, setError] = useState('');

  const tasteHint = useMemo(() => {
    if (!open) return null;
    const cats = recommendedCategories(1);
    if (cats[0]) return cats[0];
    const summary = summarizeUserMemory(readMemories());
    if (summary.topGenres[0]) {
      const topLabel = summary.topGenres[0].label;
      return {
        label: topLabel,
        type: 'movie' as const,
        tag: topLabel,
        triggerTitle: undefined,
        triggerPercent: undefined,
      };
    }
    return null;
  }, [open]);

  const drawFromPool = useCallback((items: PickerItem[], alreadySeen: Set<string>) => {
    if (items.length === 0) return;
    let candidates = items.filter((it) => !alreadySeen.has(it.id));
    let nextSeen = new Set(alreadySeen);
    if (candidates.length === 0) {
      // 整池摇完一轮后重新洗牌，避免卡死
      candidates = items;
      nextSeen = new Set();
    }
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    nextSeen.add(chosen.id);
    setSeenIds(nextSeen);
    setRolling(true);
    window.setTimeout(() => {
      setCurrent(chosen);
      setRolling(false);
    }, 180);
  }, []);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const controller = new AbortController();

    const fetchPool = async () => {
      setLoading(true);
      setError('');
      try {
        let items: PickerItem[] = [];
        if (mood === 'anime') {
          const cal = await api.bangumiCalendar(controller.signal);
          const todayWeekday = new Date().getDay() || 7;
          const allDays = cal.days.flatMap((d) =>
            d.items.map((it) => ({
              id: `bgm_${it.id}`,
              title: it.title,
              cover: it.cover,
              rating: it.rating,
              badge: d.weekday === todayWeekday ? '今日更新' : '本季新番',
              reason: d.weekday === todayWeekday ? '今日正在更新的热门新番' : '本季追番榜高人气番剧',
            }))
          );
          items = allDays;
        } else if (mood === 'hot') {
          const [mRes, tRes] = await Promise.all([
            api.hotList('douban_movie_weekly', controller.signal).catch(() => ({ items: [] as DoubanItem[] })),
            api.hotList('douban_tv_chinese', controller.signal).catch(() => ({ items: [] as DoubanItem[] })),
          ]);
          items = [...mRes.items, ...tRes.items].map((it) => ({
            id: `hot_${it.id}`,
            title: it.title,
            cover: it.cover,
            rating: it.rating,
            badge: it.isTv ? '口碑剧榜' : '电影周榜',
            reason: it.rating ? `豆瓣口碑周榜入选 · 评分 ${it.rating}` : '本周全网热议口碑佳作',
          }));
        } else if (mood === 'movie') {
          const res = await api.douban('movie', '豆瓣高分', 0, 30, controller.signal);
          items = res.items.map((it) => ({
            id: `mv_${it.id}`,
            title: it.title,
            cover: it.cover,
            rating: it.rating,
            badge: '豆瓣高分电影',
            reason: it.rating ? `高分口碑电影 · 豆瓣 ${it.rating}` : '高口碑精选电影',
          }));
        } else if (mood === 'tv') {
          const res = await api.douban('tv', '热门', 0, 30, controller.signal);
          items = res.items.map((it) => ({
            id: `tv_${it.id}`,
            title: it.title,
            cover: it.cover,
            rating: it.rating,
            badge: '热门剧集',
            reason: it.rating ? `近期热门剧集 · 豆瓣 ${it.rating}` : '当下热追剧集精选',
          }));
        } else {
          // 猜我喜欢：优先按记忆/观看进度偏好拉同类，无偏好则走豆瓣热门电影+剧集混合
          if (tasteHint) {
            const res = await api.douban(tasteHint.type, tasteHint.tag, 0, 24, controller.signal);
            const reasonPrefix = tasteHint.triggerTitle
              ? `因为你看过《${tasteHint.triggerTitle}》(${tasteHint.triggerPercent ?? 50}%)`
              : `结合你常看的「${tasteHint.label}」口味`;
            items = res.items.map((it) => ({
              id: `me_${it.id}`,
              title: it.title,
              cover: it.cover,
              rating: it.rating,
              badge: `专属 · ${tasteHint.label}`,
              reason: it.rating ? `${reasonPrefix} · 豆瓣 ${it.rating}` : reasonPrefix,
            }));
          } else {
            const res = await api.douban('movie', '热门', 0, 24, controller.signal);
            items = res.items.map((it) => ({
              id: `me_${it.id}`,
              title: it.title,
              cover: it.cover,
              rating: it.rating,
              badge: '近期热门',
              reason: it.rating ? `当下高热度佳片 · 豆瓣 ${it.rating}` : '当下高热度精选影片',
            }));
          }
        }

        if (!alive) return;
        // 过滤掉无标题数据并去重
        const uniq = new Map<string, PickerItem>();
        for (const it of items) {
          if (it.title && !uniq.has(it.title)) uniq.set(it.title, it);
        }
        const clean = [...uniq.values()];
        setPool(clean);
        if (clean.length === 0) {
          setCurrent(null);
          setError('暂时没拉到片单，请切换其他口味再试');
        } else {
          drawFromPool(clean, new Set());
        }
      } catch (err) {
        if (!alive || controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : '加载片单失败，请重试');
      } finally {
        if (alive) setLoading(false);
      }
    };

    void fetchPool();
    return () => {
      alive = false;
      controller.abort();
    };
  }, [open, mood, tasteHint, drawFromPool]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="今晚看什么片荒盲盒"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-line bg-surface shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <div className="flex items-center gap-2">
            <span className="text-lg" aria-hidden>🎲</span>
            <div>
              <h3 className="text-sm font-semibold text-content">今晚看什么 · 片荒盲盒</h3>
              <p className="text-[11px] text-faint">结合你的观看偏好与实时高分榜摇片</p>
            </div>
          </div>
          <button
            type="button"
            className="rounded-lg p-1.5 text-muted hover:text-content hover:bg-hover"
            onClick={onClose}
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        {/* 口味切换 */}
        <div className="flex flex-wrap gap-1.5 px-4 pt-3">
          {MOODS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMood(m.id)}
              className={cn(
                'rounded-full border px-2.5 py-1 text-xs transition-colors',
                mood === m.id
                  ? 'border-accent bg-accent/15 text-accent font-medium'
                  : 'border-line bg-chip text-muted hover:text-content'
              )}
            >
              {m.emoji} {m.label}
            </button>
          ))}
        </div>

        {/* 抽取结果展示 */}
        <div className="p-4">
          {loading ? (
            <div className="h-56 flex flex-col items-center justify-center gap-2 text-xs text-muted">
              <Spinner size="md" />
              <span>正在为你挑选好片…</span>
            </div>
          ) : error ? (
            <div className="h-56 flex flex-col items-center justify-center gap-2 text-xs text-faint">
              <span>{error}</span>
            </div>
          ) : current ? (
            <div
              className={cn(
                'rounded-xl border border-line bg-card p-3.5 flex gap-3.5 transition-all duration-200',
                rolling && 'opacity-50 scale-[0.98]'
              )}
            >
              <div className="w-28 h-40 rounded-lg overflow-hidden bg-chip shrink-0 shadow">
                {current.cover ? (
                  <SmartImage
                    url={current.cover}
                    mode={imageProxyMode}
                    customProxy={customImageProxy}
                    alt={current.title}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-3xl text-faint">🎬</div>
                )}
              </div>
              <div className="min-w-0 flex-1 flex flex-col justify-between py-0.5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-medium text-accent">
                      {current.badge}
                    </span>
                    {current.rating && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-500">
                        ★ {current.rating}
                      </span>
                    )}
                  </div>
                  <h4 className="text-base font-semibold text-content leading-snug line-clamp-2">
                    {current.title}
                  </h4>
                  <p className="text-xs text-muted leading-relaxed">{current.reason}</p>
                </div>
                <div className="flex items-center gap-2 pt-3">
                  <button
                    type="button"
                    className="btn-ghost btn-sm flex-1 justify-center"
                    onClick={() => drawFromPool(pool, seenIds)}
                    disabled={pool.length <= 1}
                  >
                    🎲 换一部
                  </button>
                  <button
                    type="button"
                    className="btn-primary btn-sm flex-1 justify-center"
                    onClick={() => {
                      onPick(current.title);
                      onClose();
                    }}
                  >
                    ▶ 立即搜索观看
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
