'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { db, type HistoryEntry } from '@/lib/db';
import { useAppStore } from '@/lib/store';
import { calcWatchPercent } from '@/lib/watch-progress';
import { formatRelativeTime, formatTime } from '@/lib/utils';
import {
  USER_MEMORY_CHANGED_EVENT,
  readMemories,
  type MemoryEvent,
} from '@/lib/user-memory';
import { SmartImage } from './smart-image';

/**
 * 首页「继续观看 & 最近足迹」快返条：
 * - 展示最近观看的最多 4 部影片（带实时已观看进度条、集数、上次停留时间），点击一键续播；
 * - 若有最近游玩的游戏足迹，附带一张轻巧续玩卡，右侧提供直达「我的记忆」入口；
 * - 没有任何本机历史或记忆时完全不渲染，保持新用户首屏干净。
 */
export function ResumeStrip({ onOpenPicker }: { onOpenPicker?: () => void }) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [lastGame, setLastGame] = useState<MemoryEvent | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const list = await db.history.orderBy('timestamp').reverse().limit(4).toArray();
        if (alive) setHistory(list);
      } catch {
        /* IndexedDB 不可用时静默 */
      }
      const memories = readMemories();
      const game = memories.find((m) => m.kind === 'game') ?? null;
      if (alive) setLastGame(game);
    };
    void load();
    const onMemChange = () => {
      const game = readMemories().find((m) => m.kind === 'game') ?? null;
      setLastGame(game);
    };
    window.addEventListener(USER_MEMORY_CHANGED_EVENT, onMemChange);
    return () => {
      alive = false;
      window.removeEventListener(USER_MEMORY_CHANGED_EVENT, onMemChange);
    };
  }, []);

  if (history.length === 0 && !lastGame) {
    if (!onOpenPicker) return null;
    return (
      <section aria-label="观影灵感" className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-raised px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-lg" aria-hidden>🎲</span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-content">不知道今晚看什么？</p>
              <p className="text-xs text-faint truncate">按高分电影 / 热门剧集 / 今日新番一键摇出好片</p>
            </div>
          </div>
          <button type="button" className="btn-primary btn-sm shrink-0" onClick={onOpenPicker}>
            🎲 摇一部好片
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="继续观看与最近足迹" className="mb-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="section-heading text-content">继续观看</h2>
          <Link
            href="/memory"
            className="text-xs text-muted hover:text-accent transition-colors"
          >
            我的记忆 →
          </Link>
        </div>
        {onOpenPicker && (
          <button
            type="button"
            className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-xs font-medium text-accent hover:bg-accent/20 transition-colors"
            onClick={onOpenPicker}
          >
            🎲 今晚看什么
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {history.map((h) => {
          const percent = calcWatchPercent(h.playbackPosition, h.duration);
          const params = new URLSearchParams({
            source: h.sourceKey,
            id: h.vodId,
            index: String(h.episodeIndex || 0),
            title: h.title,
          });
          if (h.sourceUrl) params.set('sourceUrl', h.sourceUrl);
          if (h.playbackPosition > 5 && percent < 98) {
            params.set('position', String(Math.floor(h.playbackPosition)));
          }
          return (
            <Link
              key={h.id}
              href={`/watch?${params.toString()}`}
              className="group card flex gap-3 p-2.5 hover:border-accent/50 transition-all overflow-hidden"
            >
              <div className="relative w-14 h-20 rounded-md overflow-hidden bg-chip shrink-0">
                {h.pic ? (
                  <SmartImage
                    url={h.pic}
                    mode={imageProxyMode}
                    customProxy={customImageProxy}
                    alt={h.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-lg text-faint">🎬</div>
                )}
                {percent > 0 && (
                  <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 py-0.5 text-[10px] font-medium text-white tabular-nums">
                    {percent}%
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1 flex flex-col justify-between py-0.5">
                <div>
                  <p className="text-sm font-medium text-content truncate group-hover:text-accent transition-colors">
                    {h.title}
                  </p>
                  <p className="text-[11px] text-faint mt-0.5 truncate">
                    {h.totalEpisodes > 1 ? `第 ${h.episodeIndex + 1}/${h.totalEpisodes} 集` : '正片'}
                    {h.playbackPosition > 0 ? ` · ${formatTime(h.playbackPosition)}` : ''}
                  </p>
                </div>
                <div className="space-y-1">
                  <div className="h-1.5 w-full rounded-full bg-chip overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent transition-[width]"
                      style={{ width: `${Math.max(percent, 4)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-faint">
                    <span>{percent >= 98 ? '已看完' : '点此继续'}</span>
                    <span>{formatRelativeTime(h.timestamp)}</span>
                  </div>
                </div>
              </div>
            </Link>
          );
        })}

        {lastGame && history.length < 4 && (
          <Link
            href={lastGame.href || '/game'}
            className="group card flex items-center gap-3 p-3 hover:border-accent/50 transition-all"
          >
            <div className="w-12 h-12 rounded-xl bg-accent/15 text-accent flex items-center justify-center text-2xl shrink-0 group-hover:scale-105 transition-transform">
              🎮
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] text-accent font-medium">继续上次游玩</p>
              <p className="text-sm font-medium text-content truncate mt-0.5">{lastGame.title}</p>
              <p className="text-[11px] text-faint truncate mt-0.5">
                {lastGame.detail || formatRelativeTime(lastGame.lastAt)}
              </p>
            </div>
          </Link>
        )}
      </div>
    </section>
  );
}
