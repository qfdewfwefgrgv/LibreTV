'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DoubanCard } from './video-card';
import type { DoubanItem } from '@/lib/types';
import { cn } from '@/lib/utils';

const WEEKDAYS = [
  { id: 1, short: '一', full: '周一' },
  { id: 2, short: '二', full: '周二' },
  { id: 3, short: '三', full: '周三' },
  { id: 4, short: '四', full: '周四' },
  { id: 5, short: '五', full: '周五' },
  { id: 6, short: '六', full: '周六' },
  { id: 7, short: '日', full: '周日' },
] as const;

function todayWeekdayId(): number {
  const d = new Date().getDay();
  return d === 0 ? 7 : d;
}

interface CalendarResponse {
  days?: { weekday: number; items: DoubanItem[] }[];
}

/**
 * 首页「今日追番 · 每日放送」快捷条：
 * 复用服务端 /api/bangumi/calendar（内置 30 分钟缓存 + 豆瓣降级），
 * 默认高亮今天的新番，点任意卡片立即站内搜索并开播。
 */
export function AnimeCalendarRow({ onPick }: { onPick: (title: string) => void }) {
  const today = useMemo(() => todayWeekdayId(), []);
  const [selectedDay, setSelectedDay] = useState<number>(today);
  const [expanded, setExpanded] = useState(false);

  const query = useQuery<CalendarResponse>({
    queryKey: ['bangumi-calendar-home'],
    queryFn: async ({ signal }) => {
      const res = await fetch('/api/bangumi/calendar', { signal });
      if (!res.ok) throw new Error('calendar unavailable');
      return (await res.json()) as CalendarResponse;
    },
    staleTime: 30 * 60_000,
    retry: 0,
  });

  const dayMap = useMemo(() => {
    const map = new Map<number, DoubanItem[]>();
    for (const entry of query.data?.days ?? []) {
      if (entry.weekday >= 1 && entry.weekday <= 7 && Array.isArray(entry.items)) {
        map.set(entry.weekday, entry.items);
      }
    }
    return map;
  }, [query.data]);

  const items = dayMap.get(selectedDay) ?? [];
  if (dayMap.size === 0 || items.length === 0) return null;

  const visibleItems = expanded ? items.slice(0, 16) : items.slice(0, 8);
  const activeDayMeta = WEEKDAYS.find((d) => d.id === selectedDay) ?? WEEKDAYS[0];

  return (
    <section aria-label="今日追番日历" className="mb-8 scroll-mt-20">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="section-heading text-content">
            {selectedDay === today ? '今日追番 · 新番放送' : `${activeDayMeta.full}新番放送`}
          </h2>
          <span className="chip bg-chip text-muted">{items.length} 部</span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {WEEKDAYS.map((day) => {
            const active = day.id === selectedDay;
            const isToday = day.id === today;
            return (
              <button
                key={day.id}
                type="button"
                onClick={() => {
                  setSelectedDay(day.id);
                  setExpanded(false);
                }}
                className={cn(
                  'rounded-full border px-2 py-0.5 text-xs transition-colors',
                  active
                    ? 'border-accent bg-accent/15 text-accent font-semibold'
                    : 'border-line bg-chip text-muted hover:text-content'
                )}
                title={isToday ? `${day.full}（今天）` : day.full}
              >
                {isToday ? `今(${day.short})` : day.short}
              </button>
            );
          })}
          {items.length > 8 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="ml-1 text-xs text-muted hover:text-accent transition-colors"
            >
              {expanded ? '收起' : '更多 ›'}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
        {visibleItems.map((it, i) => (
          <div key={`${selectedDay}-${it.id}`} className="anim-rise" style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}>
            <DoubanCard
              item={{
                title: it.title,
                cover: it.cover,
                rating: it.rating,
              }}
              onClick={() => onPick(it.title)}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
