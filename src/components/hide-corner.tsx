'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * 右下角三个按钮（GitHub 热榜、电影、下载客户端）由站点外层脚本注入，id 固定。
 * 页面里如果再画一套，这里会删掉多出来的，只留外层那一套。
 * 登录、设置、历史、下载、详情打开时藏起来，避免盖住正在用的功能。
 */
const CANONICAL = '#ltrv-gh,#ltrv-home,#ltrv-dl';
const WITH_MASKS = `${CANONICAL},#ltrv-gh-mask,#ltrv-dl-mask`;
const HIDE_ON = ['/watch', '/live', '/platform-live', '/game'];
const LABELS = new Set(['GitHub 热榜', '下载客户端', '电影']);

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

function pillLabel(el: Element): string {
  const text = (el.textContent || '').replace(/\s+/g, ' ').trim().replace(/^🔥\s*/, '');
  return LABELS.has(text) ? text : '';
}

function isCanonical(el: Element): boolean {
  return el.matches(CANONICAL) || !!el.closest(CANONICAL);
}

/** 删掉重复的右下角入口，保留外层脚本注入的那一套。 */
export function removeDuplicateCornerPills(root: ParentNode = document): void {
  const owned = root instanceof Document ? root : root.ownerDocument || document;
  owned.querySelectorAll('[data-corner-actions]').forEach((el) => el.remove());
  for (const id of ['ltrv-gh', 'ltrv-home', 'ltrv-dl']) {
    const all = owned.querySelectorAll(`[id="${id}"]`);
    for (let i = 1; i < all.length; i++) all[i].remove();
  }
  const scope = root instanceof Document ? root.body : root;
  if (!scope?.querySelectorAll) return;
  scope.querySelectorAll('a,button,div').forEach((el) => {
    if (!(el instanceof HTMLElement) || isCanonical(el) || el.closest('[data-corner-actions]')) return;
    if (!pillLabel(el) || el.childElementCount > 2) return;
    const pos = getComputedStyle(el).position;
    const parent = el.parentElement;
    const parentFixed = !!parent && getComputedStyle(parent).position === 'fixed';
    if (pos !== 'fixed' && !parentFixed) return;
    const target = parentFixed && parent && !isCanonical(parent) ? parent : el;
    target.remove();
  });
}

/** 播放、直播、游戏页本身就会被这三个按钮挡住，一进页面就藏起。 */
export function HideInjectedCorner() {
  const pathname = usePathname() || '';
  const hide = HIDE_ON.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

  useEffect(() => {
    let frame = 0;
    const run = () => {
      frame = 0;
      removeDuplicateCornerPills(document);
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(run);
    };
    schedule();
    const obs = new MutationObserver(schedule);
    obs.observe(document.body, { childList: true, subtree: true });
    return () => {
      obs.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  if (!hide) return null;
  return <style>{`${WITH_MASKS}{display:none!important}`}</style>;
}
