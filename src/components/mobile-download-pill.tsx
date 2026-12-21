'use client';

import { usePathname } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type DownloadTaskEntry } from '@/lib/db';
import { cn } from '@/lib/utils';
import { useAuth } from './auth';
import { Icon } from './icon';
import { requestShowDownloadManager } from './download-manager';
import { detectSaveEnvironment } from '@/lib/download-saver';
import { downloadAccountId, taskIsVisible } from '@/lib/download-storage';

/**
 * 手机端常驻下载浮标（md 以下显示）。
 * 手机上没有顶栏「下载管理」图标，底部导航又在播放页整条隐藏——
 * 下载抽屉一旦被关掉就再也没有入口可进，看不到进度。这里在右下角保留一颗胶囊：
 * 有进行中任务时显示「下载中 42%」，只有排队 / 暂停 / 失败任务时显示对应提示，
 * 点击直接打开下载管理抽屉。没有待办任务时自动收起。
 */
export function MobileDownloadPill() {
  const pathname = usePathname();
  const { verified, user } = useAuth();
  const ownerId = downloadAccountId(verified, user);
  const tasks = useLiveQuery<DownloadTaskEntry[]>(() => verified
    ? db.downloads.orderBy('createdAt').reverse().toArray()
    : Promise.resolve([]), [verified]);

  if (!verified || !tasks) return null;

  const env = detectSaveEnvironment();
  const visibleTasks = tasks.filter((task) => taskIsVisible(task, env, ownerId));
  const active = visibleTasks.filter((t) => t.status === 'downloading');
  const waiting = visibleTasks.filter((t) => t.status === 'waiting');
  const paused = visibleTasks.filter((t) => t.status === 'paused');
  const errored = visibleTasks.filter((t) => t.status === 'error');
  if (active.length === 0 && waiting.length === 0 && paused.length === 0 && errored.length === 0) return null;

  const cur = active[0];
  const merging = Boolean(cur && cur.total > 0 && cur.finished >= cur.total);
  const pct = cur && cur.total > 0 ? Math.min(100, Math.max(0, Math.round((cur.finished / cur.total) * 100))) : 0;
  const label = cur
    ? merging
      ? '正在合并…'
      : cur.total > 0
        ? `下载中 ${pct}%`
        : '下载中…'
    : errored.length > 0
      ? `${errored.length} 个下载失败`
      : paused.length > 0
        ? `${paused.length} 个已暂停`
        : `排队中 ${waiting.length}`;

  // 播放页底部导航被隐藏，可以贴底；其余页面要避开 58px 底栏
  const onWatch = pathname.startsWith('/watch');

  return (
    <button
      type="button"
      onClick={() => requestShowDownloadManager()}
      aria-label={`打开下载管理，${label}`}
      className={cn(
        'glass fixed right-4 z-40 md:hidden flex items-center gap-2.5 rounded-full border border-line pl-3 pr-3.5 py-2 shadow-lg transition-colors active:bg-hover',
        onWatch ? 'bottom-4' : 'bottom-[calc(58px+env(safe-area-inset-bottom)+12px)]'
      )}
    >
      <Icon name="download" className="h-4 w-4 shrink-0 text-accent" />
      {active.length > 0 && (
        <span className="flex w-12 shrink-0 flex-col gap-1">
          <span className="block h-1.5 w-full overflow-hidden rounded-full bg-chip">
            <span
              className="block h-full rounded-full bg-gradient-to-r from-accent via-accent3 to-accent2 transition-[width] duration-500"
              style={{ width: `${merging ? 100 : pct}%` }}
            />
          </span>
        </span>
      )}
      <span className="whitespace-nowrap text-xs font-medium text-content">{label}</span>
    </button>
  );
}
