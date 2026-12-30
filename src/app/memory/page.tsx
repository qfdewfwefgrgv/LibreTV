'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Header } from '@/components/header';
import { SiteFooter } from '@/components/site-footer';
import { useAuth } from '@/components/auth';
import { useToast } from '@/components/toast';
import { Icon } from '@/components/icon';
import { cn, formatRelativeTime } from '@/lib/utils';
import {
  MEMORY_KIND_META,
  USER_MEMORY_CHANGED_EVENT,
  addMemoryNote,
  clearAllMemories,
  filterMemories,
  hydrateMemoryFromExistingStores,
  readMemories,
  removeMemory,
  summarizeUserMemory,
  type MemoryEvent,
  type MemoryKind,
} from '@/lib/user-memory';

const FILTER_TABS: { key: MemoryKind | 'all'; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'watch', label: '🎬 观影' },
  { key: 'game', label: '🎮 游戏' },
  { key: 'download', label: '📥 下载' },
  { key: 'favorite', label: '⭐ 收藏' },
  { key: 'search', label: '🔍 搜索' },
  { key: 'map', label: '🗺️ 地图' },
  { key: 'note', label: '📝 备忘' },
];

function dateBucketLabel(ts: number, now: number): string {
  const d = new Date(ts);
  const cur = new Date(now);
  const startToday = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate()).getTime();
  const startYesterday = startToday - 86_400_000;
  const startWeek = startToday - 6 * 86_400_000;
  if (ts >= startToday) return '今天';
  if (ts >= startYesterday) return '昨天';
  if (ts >= startWeek) return '最近 7 天';
  return `${d.getFullYear()}年${d.getMonth() + 1}月`;
}

export default function MemoryPage() {
  const { verified, user, openLogin } = useAuth();
  const { toast } = useToast();
  const [items, setItems] = useState<MemoryEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState<MemoryKind | 'all'>('all');
  const [query, setQuery] = useState('');
  const [noteInput, setNoteInput] = useState('');

  useEffect(() => {
    let active = true;
    void hydrateMemoryFromExistingStores().then((list) => {
      if (active) {
        setItems(list);
        setLoading(false);
      }
    });
    const onChange = () => setItems(readMemories());
    window.addEventListener(USER_MEMORY_CHANGED_EVENT, onChange);
    return () => {
      active = false;
      window.removeEventListener(USER_MEMORY_CHANGED_EVENT, onChange);
    };
  }, []);

  const summary = useMemo(() => summarizeUserMemory(items), [items]);
  const visible = useMemo(() => filterMemories(items, { kind, query }), [items, kind, query]);

  const grouped = useMemo(() => {
    const now = Date.now();
    const groups: { label: string; list: MemoryEvent[] }[] = [];
    const map = new Map<string, MemoryEvent[]>();
    for (const item of visible) {
      const label = dateBucketLabel(item.lastAt, now);
      let bucket = map.get(label);
      if (!bucket) {
        bucket = [];
        map.set(label, bucket);
        groups.push({ label, list: bucket });
      }
      bucket.push(item);
    }
    return groups;
  }, [visible]);

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = noteInput.trim();
    if (!trimmed) return;
    addMemoryNote(trimmed);
    setNoteInput('');
    setItems(readMemories());
    toast('已写入你的记忆清单', 'success');
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(summary.aiPromptText);
      toast('已复制你的观影与游戏画像，可直接粘贴给 AI 推荐新片', 'success');
    } catch {
      toast('复制失败，请检查剪贴板权限', 'error');
    }
  };

  const handleExport = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      account: verified && user ? user.username : 'local',
      summary: {
        total: summary.total,
        counts: summary.counts,
        activeDays: summary.activeDays,
        topGenres: summary.topGenres,
      },
      memories: items,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `libretv-memory-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('已导出个人记忆 JSON', 'success');
  };

  const handleClear = () => {
    if (!items.length) return;
    if (!window.confirm(`确定清空全部 ${items.length} 条记忆记录？清空后不可恢复。`)) return;
    clearAllMemories();
    setItems([]);
    toast('已清空记忆记录', 'info');
  };

  const cloudSyncActive = verified && user?.role !== 'guest';

  return (
    <div className="min-h-screen flex flex-col">
      <Header showSearch />
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-6 pb-28 md:pb-12">
        {/* 页头与同步状态 */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h1 className="text-lg font-semibold text-content flex items-center gap-2">
              <span aria-hidden>🧠</span>
              我的记忆
            </h1>
            <p className="text-xs text-faint mt-0.5">
              自动记住你看过的电影剧集、玩过的游戏战绩、下载与搜索足迹
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {cloudSyncActive ? (
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-500">
                ☁ 账号云同步已开启
              </span>
            ) : (
              <button
                type="button"
                onClick={openLogin}
                className="rounded-full border border-line bg-card px-2.5 py-1 text-[11px] text-muted hover:text-accent hover:border-accent/50"
              >
                本机记忆 · 登录后跨端同步
              </button>
            )}
          </div>
        </div>

        {/* 记忆画像总览卡 */}
        <section className="card p-4 mb-4 space-y-3">
          <p className="text-sm text-content leading-relaxed">{summary.summaryText}</p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { label: '看过影片', value: summary.counts.watch, icon: '🎬', filter: 'watch' as const },
              { label: '玩过游戏', value: summary.counts.game, icon: '🎮', filter: 'game' as const },
              { label: '离线下载', value: summary.counts.download, icon: '📥', filter: 'download' as const },
              { label: '搜片足迹', value: summary.counts.search, icon: '🔍', filter: 'search' as const },
            ].map((stat) => (
              <button
                key={stat.label}
                type="button"
                onClick={() => setKind(stat.filter)}
                className="rounded-xl border border-line bg-surface-raised/60 px-3 py-2.5 text-left transition-colors hover:border-accent/50"
              >
                <div className="text-[11px] text-faint">
                  {stat.icon} {stat.label}
                </div>
                <div className="mt-1 text-lg font-bold text-content tabular-nums">{stat.value}</div>
              </button>
            ))}
          </div>

          {summary.topGenres.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-faint">偏爱题材：</span>
              {summary.topGenres.map((g) => (
                <Link
                  key={g.label}
                  href={`/?s=${encodeURIComponent(g.label)}`}
                  className="rounded-full border border-accent/35 bg-accent/10 px-2.5 py-0.5 text-[11px] text-accent hover:bg-accent/20"
                >
                  {g.label} · {g.count}
                </Link>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-line/70">
            <button
              type="button"
              onClick={() => void handleCopyPrompt()}
              disabled={items.length === 0}
              className="btn-ghost btn-sm text-xs disabled:opacity-40"
            >
              📋 复制画像给 AI 荐片
            </button>
            <Link href="/ai" className="btn-ghost btn-sm text-xs">
              去 AI 模型库 ›
            </Link>
            <button
              type="button"
              onClick={handleExport}
              disabled={items.length === 0}
              className="btn-ghost btn-sm text-xs disabled:opacity-40"
            >
              导出 JSON
            </button>
            <button
              type="button"
              onClick={handleClear}
              disabled={items.length === 0}
              className="ml-auto text-xs text-faint hover:text-danger disabled:opacity-40"
            >
              清空记忆
            </button>
          </div>
        </section>

        {/* 快速记一条想看 / 备忘 */}
        <form onSubmit={handleAddNote} className="mb-4 flex gap-2">
          <input
            type="text"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            maxLength={100}
            placeholder="记一条想看的影片或备忘（如：周末补《黑神话》纪录片）…"
            className="flex-1 rounded-xl border border-line bg-card px-3.5 py-2 text-sm text-content placeholder:text-faint outline-none focus:border-accent"
          />
          <button type="submit" disabled={!noteInput.trim()} className="btn-primary btn-sm shrink-0 px-4 disabled:opacity-40">
            记一笔
          </button>
        </form>

        {/* 分类筛选 + 记忆检索 */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setKind(t.key)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs transition-colors',
                  kind === t.key
                    ? 'border-accent bg-accent/15 text-accent font-medium'
                    : 'border-line bg-card text-muted hover:text-content'
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="在记忆里搜片名 / 游戏…"
            className="ml-auto w-full sm:w-52 rounded-full border border-line bg-card px-3 py-1 text-xs text-content placeholder:text-faint outline-none focus:border-accent"
          />
        </div>

        {/* 时间线列表 */}
        {loading ? (
          <div className="card p-10 text-center text-sm text-faint">正在整理你的记忆足迹…</div>
        ) : grouped.length === 0 ? (
          <div className="card p-10 text-center space-y-2">
            <p className="text-sm text-content">
              {query || kind !== 'all' ? '没有匹配的记忆条目' : '暂无记忆足迹'}
            </p>
            <p className="text-xs text-faint">
              看过的电影、玩过的游戏、搜过的片名和下载记录都会自动保存在这里。
            </p>
            <div className="pt-2 flex justify-center gap-2">
              <Link href="/" className="btn-primary btn-sm">去首页找片</Link>
              <Link href="/game" className="btn-ghost btn-sm">去游戏盒</Link>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {grouped.map((group) => (
              <section key={group.label}>
                <h2 className="mb-2 text-xs font-semibold text-muted">{group.label}</h2>
                <ul className="space-y-2">
                  {group.list.map((item) => {
                    const meta = MEMORY_KIND_META[item.kind];
                    return (
                      <li
                        key={item.id}
                        className="card p-3 flex items-start gap-3 transition-colors hover:border-accent/40"
                      >
                        <span
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-surface-raised border border-line text-base"
                          aria-hidden
                        >
                          {meta.emoji}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-medium text-content truncate max-w-full">
                              {item.title}
                            </span>
                            <span className="rounded bg-chip px-1.5 py-0.5 text-[10px] text-muted">
                              {item.tag || meta.label}
                            </span>
                            {item.count > 1 && (
                              <span className="text-[10px] text-faint">×{item.count} 次</span>
                            )}
                          </div>
                          {item.detail && (
                            <p className="mt-0.5 text-xs text-muted truncate">{item.detail}</p>
                          )}
                          {typeof item.percent === 'number' && item.percent > 0 && (
                            <div className="mt-1.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-chip">
                              <div
                                className="h-full rounded-full bg-accent"
                                style={{ width: `${item.percent}%` }}
                              />
                            </div>
                          )}
                          <p className="mt-1 text-[11px] text-faint">
                            最近活动：{formatRelativeTime(item.lastAt)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.href && (
                            <Link
                              href={item.href}
                              className="rounded-lg bg-accent/15 px-2.5 py-1.5 text-xs font-medium text-accent hover:bg-accent/25 whitespace-nowrap"
                            >
                              {meta.actionLabel}
                            </Link>
                          )}
                          <button
                            type="button"
                            aria-label={`删除记忆 ${item.title}`}
                            onClick={() => {
                              removeMemory(item.id);
                              setItems(readMemories());
                            }}
                            className="rounded-lg bg-chip p-1.5 text-muted hover:text-danger transition-colors"
                          >
                            <Icon name="trash" className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
