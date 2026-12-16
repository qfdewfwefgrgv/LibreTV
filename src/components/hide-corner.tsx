'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { cornerShouldHide } from '@/lib/corner-hide';

/**
 * 右下角三个按钮（GitHub 热榜、电影、下载客户端）由站点外层脚本注入，id 固定。
 * 只在首页浏览时显示。打开其他页面，或登录、设置、历史、下载、详情等功能时藏起。
 * 页面里如果再画一套，这里会删掉多出来的，只留外层那一套。
 */
const CANONICAL = '#ltrv-gh,#ltrv-home,#ltrv-dl';
const CORNER_IDS = ['ltrv-gh', 'ltrv-home', 'ltrv-dl', 'ltrv-gh-mask', 'ltrv-dl-mask'];
const LABELS = new Set(['GitHub 热榜', '下载客户端', '电影']);
const SYNC_EVENT = 'ltrv-corner-sync';

function requestCornerSync() {
  document.dispatchEvent(new Event(SYNC_EVENT));
}

export function useHideCornerActions(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    const next = Number(root.dataset.hideCorner || '0') + 1;
    root.dataset.hideCorner = String(next);
    requestCornerSync();
    return () => {
      const left = Number(root.dataset.hideCorner || '1') - 1;
      if (left <= 0) delete root.dataset.hideCorner;
      else root.dataset.hideCorner = String(left);
      requestCornerSync();
    };
  }, [active]);
}

function explicitCount(): number {
  const n = Number(document.documentElement.dataset.hideCorner || '0');
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** 登录、设置、历史、下载、详情等面板。外层三个按钮自己的弹层不算。 */
function foreignDialogOpen(): boolean {
  const nodes = document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]');
  for (const node of nodes) {
    if (!(node instanceof Element)) continue;
    if (node.closest(`${CANONICAL},#ltrv-gh-mask,#ltrv-dl-mask`)) continue;
    return true;
  }
  return false;
}

function applyCornerVisibility(hidden: boolean) {
  document.documentElement.toggleAttribute('data-corner-hidden', hidden);
  for (const id of CORNER_IDS) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (hidden) el.style.setProperty('display', 'none', 'important');
    else el.style.removeProperty('display');
  }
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

/** 离开首页或打开其他功能时藏起右下角三个按钮，回到首页再显示。 */
export function HideInjectedCorner() {
  const pathname = usePathname() || '/';

  useEffect(() => {
    let frame = 0;
    const run = () => {
      frame = 0;
      removeDuplicateCornerPills(document);
      applyCornerVisibility(cornerShouldHide(pathname, explicitCount(), foreignDialogOpen()));
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(run);
    };
    schedule();
    const obs = new MutationObserver(schedule);
    obs.observe(document.body, { childList: true, subtree: true });
    document.addEventListener(SYNC_EVENT, schedule);
    return () => {
      obs.disconnect();
      document.removeEventListener(SYNC_EVENT, schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [pathname]);

  return null;
}
