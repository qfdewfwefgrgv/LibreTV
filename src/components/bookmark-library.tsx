'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { syncNow, useSyncStore } from '@/lib/cloud-sync';
import { deleteWatchBookmark } from '@/lib/watch-bookmark-store';
import { resolveSource, useAppStore } from '@/lib/store';
import { buildWatchUrl, formatTime } from '@/lib/utils';
import { EmptyState, LoadingState } from './states';
import { useToast } from './toast';

export function BookmarkLibrary({ ownerId }: { ownerId: string }) {
  const [query, setQuery] = useState('');
  const { toast } = useToast();
  const syncState = useSyncStore((state) => state.state);
  const customAPIs = useAppStore((state) => state.customAPIs);
  const envSources = useAppStore((state) => state.envSources);
  const bookmarks = useLiveQuery(
    () => db.watchBookmarkItems.where('ownerId').equals(ownerId).filter((item) => !item.deleted)
      .toArray().then((items) => items.sort((a, b) => b.updatedAt - a.updatedAt)).catch(() => null),
    [ownerId],
  );
  const match = query.trim().toLowerCase();
  const visible = bookmarks?.filter((item) => !match || `${item.title} ${item.note}`.toLowerCase().includes(match));

  return (
    <section aria-label="片段书签">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          type="search"
          className="min-w-32 flex-1 rounded-md border border-line bg-surface px-3 py-2 text-sm text-content"
          aria-label="搜索书签"
          placeholder="搜索影片名或备注"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button
          type="button"
          className="btn-ghost btn-sm"
          disabled={syncState === 'syncing'}
          onClick={() => void syncNow().then((ok) => {
            toast(ok ? '书签已同步' : '暂时无法同步，联网后会重试', ok ? 'success' : 'warning');
          })}
        >
          {syncState === 'syncing' ? '同步中…' : '立即同步'}
        </button>
      </div>
      {bookmarks === undefined ? <LoadingState /> : bookmarks === null ? (
        <p className="p-3 text-sm text-muted">当前设备无法读取书签，请刷新后重试。</p>
      ) : visible?.length === 0 ? (
        <EmptyState icon="book"
          title={bookmarks.length ? '没有匹配的书签' : '还没有片段书签'}
          description={bookmarks.length ? '试试其他影片名或备注。' : '在播放页记录一个时间点，即可从这里回到该片段。'}
        />
      ) : (
        <ul className="space-y-2">
          {visible?.map((item) => {
            const source = resolveSource({ customAPIs, envSources }, item.sourceKey);
            const href = buildWatchUrl({
              sourceKey: item.sourceKey, vodId: item.vodId, index: item.index, title: item.title,
              sourceUrl: source?.url, detail: source?.detail, bookmark: item.seconds,
            });
            return (
              <li key={item.key} className="flex items-center gap-2 rounded-xl border border-line bg-card p-3">
                <Link href={href} className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-content hover:text-accent">{item.title || item.vodId}</p>
                  <p className="mt-1 truncate text-xs text-muted">
                    <span className="font-medium tabular-nums text-accent">{formatTime(item.seconds)}</span>
                    {` · 第 ${item.index + 1} 集`}{item.note && ` · ${item.note}`}
                  </p>
                </Link>
                <button
                  type="button"
                  className="btn-ghost btn-sm shrink-0"
                  aria-label={`删除 ${item.title || item.vodId} ${formatTime(item.seconds)} 的书签`}
                  onClick={() => void deleteWatchBookmark(ownerId, item.key).catch(() => toast('书签删除失败，请重试', 'error'))}
                >
                  删除
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
