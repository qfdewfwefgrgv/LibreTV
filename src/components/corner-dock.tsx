'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from './auth';
import { useUpstreamUpdate } from '@/lib/upstream-update';

const DISMISS_KEY = 'ltv-corner-update-dismissed';
const RELEASES = 'https://github.com/LibreSpark/LibreTV/releases';

/**
 * 手机右下角三个快捷入口：GitHub 热榜、电影、下载客户端。
 * 登录、设置、历史、下载、详情，或离开首页时收起来，避免盖住正在用的功能。
 */
export function CornerDock() {
  const pathname = usePathname();
  const { version } = useAuth();
  const update = useUpstreamUpdate(version);
  const [overlay, setOverlay] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      setDismissed(sessionStorage.getItem(DISMISS_KEY) === '1');
    } catch {
      /* 读不到会话存储就继续显示 */
    }
    const root = document.documentElement;
    const sync = () => setOverlay(Number(root.dataset.hideCorner || '0') > 0);
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ['data-hide-corner'] });
    return () => obs.disconnect();
  }, []);

  if (pathname !== '/' || overlay) return null;

  const newer = update?.status === 'newer' && update.latest && !dismissed;

  return (
    <div data-corner-actions className="fixed bottom-4 right-3 z-40 flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-2 lg:hidden">
      <a
        href="https://github.com/trending"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white shadow-lg"
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <path d="M12 2c1.2 2.4.6 4.2-.4 5.4-.8 1-1.6 1.6-1.6 3 0 .6.2 1.2.6 1.7C9.4 11.2 8.6 9.8 8.6 8.2 6.4 10 5 12.6 5 15.2 5 19 8.1 22 12 22s7-3 7-6.8c0-3.2-1.8-5.4-3.4-6.8-.2 1.4-.8 2.4-1.6 3.1.2-.8.2-1.8-.2-2.8C13 6.6 12.4 4.2 12 2z" />
        </svg>
        GitHub 热榜
      </a>
      <Link
        href="/?cat=movie&tag=热门"
        className="inline-flex items-center gap-1.5 rounded-full bg-slate-700/90 px-3.5 py-2 text-sm font-medium text-white shadow-lg"
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 7h16M4 12h16M4 17h10" />
        </svg>
        电影
      </Link>
      <div className="flex items-center gap-2">
        {newer && (
          <div className="flex items-center gap-2 rounded-2xl bg-slate-900/90 px-3 py-2 text-white shadow-lg">
            <span className="text-xs leading-tight">
              发现新版本
              <br />
              v{update.latest}
            </span>
            <a
              href={`${RELEASES}/tag/v${update.latest}`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white"
            >
              立即更新
            </a>
            <button
              type="button"
              aria-label="关闭更新提示"
              className="px-1 text-sm text-white/80"
              onClick={() => {
                try {
                  sessionStorage.setItem(DISMISS_KEY, '1');
                } catch {
                  /* 写不进去也先从界面拿掉 */
                }
                setDismissed(true);
              }}
            >
              ×
            </button>
          </div>
        )}
        <a
          href={RELEASES}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center rounded-full bg-blue-600 px-3.5 py-2 text-sm font-medium text-white shadow-lg"
        >
          下载客户端
        </a>
      </div>
    </div>
  );
}
