'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { DoubanCard } from './video-card';
import {
  recommendedCategories,
  type CategoryKey,
  type RecommendedCategory,
} from '@/lib/watch-cats';
import { cn } from '@/lib/utils';

/**
 * 猜你喜欢：按用户「实际观看时长百分比」（>=30% 触发、>=50% 强推荐）动态推送同类影片。
 * 例如：先看了某动漫超过 50% 会优先推送动漫；后续看了某科幻片超过 30%/50% 时会自动切到优先推送科幻，
 * 同时在上方保留多个兴趣标签方便一键切换。
 */
export function ForYouRow({ onPick }: { onPick: (title: string) => void }) {
  const [targets, setTargets] = useState<RecommendedCategory[]>([]);
  const [selectedKey, setSelectedKey] = useState<CategoryKey | null>(null);

  useEffect(() => {
    const sync = () => {
      const next = recommendedCategories(4);
      setTargets(next);
      // 有新的首选类型产生时自动跟到最新偏好
      setSelectedKey(next[0]?.key ?? null);
    };
    sync();
    window.addEventListener('libretv:watch-category', sync);
    return () => window.removeEventListener('libretv:watch-category', sync);
  }, []);

  const active = targets.find((t) => t.key === selectedKey) ?? targets[0] ?? null;

  const query = useQuery({
    queryKey: ['for-you', active?.key, active?.type, active?.tag],
    queryFn: ({ signal }) => api.douban(active!.type, active!.tag, 0, 12, signal),
    enabled: Boolean(active),
    staleTime: 600_000,
  });

  if (!active) return null;
  const items = (query.data?.items ?? []).slice(0, 12);
  if (items.length === 0) return null;

  const reason =
    active.triggerTitle && active.triggerPercent
      ? `看过《${active.triggerTitle}》${active.triggerPercent}%`
      : '根据你的观看记录';

  return (
    <section aria-label="猜你喜欢" className="mb-8 scroll-mt-20">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="section-heading text-content">猜你喜欢 · {active.label}</h2>
          <span className="chip bg-chip text-muted max-w-[16rem] truncate" title={reason}>
            {reason}
          </span>
        </div>
        {targets.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {targets.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setSelectedKey(t.key)}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-xs transition-colors',
                  t.key === active.key
                    ? 'border-accent bg-accent/15 text-accent font-medium'
                    : 'border-line bg-chip text-muted hover:text-content'
                )}
              >
                {t.label}
                {t.triggerPercent ? ` ${t.triggerPercent}%` : ''}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
        {items.map((it, i) => (
          <div key={it.id} className="anim-rise" style={{ animationDelay: `${Math.min(i, 16) * 35}ms` }}>
            <DoubanCard
              item={{
                title: it.title,
                cover: it.cover,
                rating: it.rating,
                kind: it.isTv ? '剧集' : '电影',
              }}
              onClick={() => onPick(it.title)}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
