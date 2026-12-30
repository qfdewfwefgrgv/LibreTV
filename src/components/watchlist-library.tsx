'use client';

import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { buildWatchUrl } from '@/lib/utils';
import { listWatchlist, moveWatchlistItem, removeFromWatchlist } from '@/lib/watchlist-store';
import { EmptyState, LoadingState } from './states';
import { useToast } from './toast';

export function WatchlistLibrary({ ownerId }: { ownerId: string }) {
  const rows = useLiveQuery(() => listWatchlist(ownerId), [ownerId]);
  const { toast } = useToast();
  const showError = () => toast('未能保存待看清单的修改，请重试', 'error');
  if (!rows) return <LoadingState />;
  if (!rows.length) {
    return <EmptyState icon="clock" title="待看清单还是空的" description="在搜索结果中点击「稍后再看」，就能把影片放到这里。" />;
  }
  return (
    <ol className="space-y-2" aria-label="稍后再看清单">
      {rows.map((item, index) => (
        <li key={item.itemId} className="card flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-3">
          <Link className="min-w-0 flex-1 truncate text-sm font-medium text-content hover:text-accent"
            href={buildWatchUrl(item)} title={item.title}>
            {item.title}
          </Link>
          <div className="flex items-center gap-1">
            <button type="button" className="btn-ghost btn-sm" disabled={index === 0} aria-label={`上移 ${item.title}`}
              onClick={() => void moveWatchlistItem(ownerId, item.itemId, -1).catch(showError)}>上移</button>
            <button type="button" className="btn-ghost btn-sm" disabled={index === rows.length - 1} aria-label={`下移 ${item.title}`}
              onClick={() => void moveWatchlistItem(ownerId, item.itemId, 1).catch(showError)}>下移</button>
            <button type="button" className="btn-ghost btn-sm" aria-label={`移除 ${item.title}`}
              onClick={() => void removeFromWatchlist(ownerId, item.itemId).catch(showError)}>移除</button>
          </div>
        </li>
      ))}
    </ol>
  );
}
