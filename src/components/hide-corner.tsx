'use client';

import { useEffect } from 'react';

/** 登录、设置、历史、下载、详情等面板打开时，藏起右下角的三个快捷入口。 */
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
