'use client';

import { useEffect, useState } from 'react';

/**
 * 云顶自走棋（8 人竞技场）
 * 游戏本体是独立的单文件页，桌面端用 `/game/autochess.html`，
 * 手机 / 触屏设备用触屏适配版 `/game/autochess-mobile.html`。
 * 这里只负责内嵌，避免把整页 DOM / 状态机搬进 React。
 */
function preferMobile() {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  return window.innerWidth <= 900 || (coarse && window.innerWidth <= 1100);
}

export function AutoChessGame() {
  const [mobile, setMobile] = useState(preferMobile);

  useEffect(() => {
    const sync = () => setMobile(preferMobile());
    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
    };
  }, []);

  if (mobile) {
    return (
      <iframe
        src="/game/autochess-mobile.html"
        title="云顶自走棋 · 手游版"
        className="h-[80dvh] min-h-[560px] w-full max-w-none rounded-lg border border-line bg-[#eef2f8]"
        allow="autoplay; fullscreen"
      />
    );
  }

  return (
    <div className="w-full max-w-[1320px]">
      <iframe
        src="/game/autochess.html"
        title="云顶自走棋 · 8人竞技场"
        className="h-[min(900px,86vh)] min-h-[560px] w-full rounded-lg border border-line bg-[#06090f]"
        allow="autoplay; fullscreen"
      />
    </div>
  );
}
