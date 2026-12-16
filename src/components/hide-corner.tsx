'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * 右下角三个按钮（GitHub 热榜、电影、下载客户端）由站点外层注入，id 固定。
 * 登录、设置、历史、下载、详情打开时藏起来，避免盖住正在用的功能。
 */
const INJECTED_CORNER = '#ltrv-gh,#ltrv-home,#ltrv-dl';
const HIDE_ON = ['/watch', '/live', '/platform-live', '/game'];

export function useHideCornerActions(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    const next = Number(root.dataset.hideCorner || '0') + 1;
    root.dataset.hideCorner = String(next);
    return () => {
      const left = Number(root.dataset.hideCorner || '1') - 1;
      if (left <= 0) delete root.dataset.hideCorner;
      else root.dataset.hideCorner = String(left);
    };
  }, [active]);
}

/** 播放、直播、游戏页本身就会被这三个按钮挡住，一进页面就藏起。 */
export function HideInjectedCorner() {
  const pathname = usePathname() || '';
  const hide = HIDE_ON.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  if (!hide) return null;
  return <style>{`${INJECTED_CORNER}{display:none!important}`}</style>;
}
