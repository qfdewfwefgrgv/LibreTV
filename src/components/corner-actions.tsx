'use client';

import Link from 'next/link';
import { requestShowDownloadManager } from './download-manager';
import { useAuth } from './auth';

/**
 * 首页右下角三颗快捷入口（GitHub 热榜 / 电影 / 下载客户端）。
 * id 沿用 HideInjectedCorner 约定的 #ltrv-gh / #ltrv-home / #ltrv-dl，
 * 由 HideInjectedCorner 统一在离开首页或打开弹层面板时隐藏。
 * 「下载」入口只对已登录用户出现——与播放页、我的页保持一致的收口口径。
 */
export function CornerActions() {
  const { verified } = useAuth();
  return (
    <div className="fixed bottom-4 right-4 z-30 hidden md:flex flex-col items-end gap-2">
      <Link
        id="ltrv-gh"
        href="/github"
        className="inline-flex h-9 items-center rounded-full border border-line bg-surface/90 px-3.5 text-xs font-medium text-content shadow-lg backdrop-blur-xl transition-colors hover:border-accent/50 hover:text-accent"
      >
        GitHub 热榜
      </Link>
      <Link
        id="ltrv-home"
        href="/?cat=movie&tag=热门"
        className="inline-flex h-9 items-center rounded-full border border-line bg-surface/90 px-3.5 text-xs font-medium text-content shadow-lg backdrop-blur-xl transition-colors hover:border-accent/50 hover:text-accent"
      >
        电影
      </Link>
      {verified && (
        <div id="ltrv-dl">
          <button
            id="ltrv-dl-btn"
            type="button"
            onClick={() => requestShowDownloadManager()}
            className="inline-flex h-9 items-center rounded-full border border-transparent bg-accent px-3.5 text-xs font-medium text-on-accent shadow-lg transition-opacity hover:opacity-90"
          >
            下载客户端
          </button>
        </div>
      )}
    </div>
  );
}