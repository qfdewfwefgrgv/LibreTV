'use client';

import { useEffect } from 'react';
import { Suspense } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { cornerVisibility, type CornerVisibility } from '@/lib/corner-hide';

/**
 * 右下角三个按钮（GitHub 热榜、电影、下载客户端）由站点外层脚本注入，id 固定。
 * 只在首页浏览时显示。打开其他页面，登录、设置、历史、详情，或「下载客户端」弹层时藏起。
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
function isVisibleDialog(node: Element): boolean {
  if (node.getAttribute('aria-hidden') === 'true') return false;
  const style = getComputedStyle(node);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  return node.getClientRects().length > 0;
}

function foreignDialogOpen(): boolean {
  const nodes = document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]');
  for (const node of nodes) {
    if (!(node instanceof Element)) continue;
    if (node.closest(`${CANONICAL},#ltrv-gh-mask,#ltrv-dl-mask`)) continue;
    // 有些面板关闭后仍留在 DOM 里，只是 display:none / aria-hidden。
    // 之前它们也会被算成「弹层打开」，导致 PC 端按钮一直不出现。
    if (!isVisibleDialog(node)) continue;
    return true;
  }
  return false;
}

const BUTTON_IDS = ['ltrv-gh', 'ltrv-home', 'ltrv-dl-btn'];

function setCornerDisplay(id: string, hidden: boolean) {
  const el = document.getElementById(id);
  if (!el) return;
  if (hidden) el.style.setProperty('display', 'none', 'important');
  else el.style.removeProperty('display');
}

function applyCornerVisibility(mode: CornerVisibility) {
  const root = document.documentElement;
  root.toggleAttribute('data-corner-hidden', mode === 'hide-all');
  root.toggleAttribute('data-corner-buttons-hidden', mode === 'hide-buttons');
  if (mode === 'hide-all') {
    for (const id of CORNER_IDS) setCornerDisplay(id, true);
    setCornerDisplay('ltrv-dl-btn', false);
    return;
  }
  if (mode === 'hide-buttons') {
    // 下载弹层在 #ltrv-dl 里面，不能把整个容器藏掉，只藏三颗按钮。
    for (const id of ['ltrv-dl', 'ltrv-dl-mask', 'ltrv-gh-mask']) setCornerDisplay(id, false);
    for (const id of BUTTON_IDS) setCornerDisplay(id, true);
    return;
  }
  for (const id of [...CORNER_IDS, 'ltrv-dl-btn']) setCornerDisplay(id, false);
}

function downloadPanelOpen(): boolean {
  return document.getElementById('ltrv-dl-mask')?.classList.contains('on') ?? false;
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

function CornerWatcher() {
  const pathname = usePathname() || '/';
  const search = useSearchParams().toString();

  useEffect(() => {
    let frame = 0;
    let maskObs: MutationObserver | null = null;
    let late = 0;
    const run = () => {
      frame = 0;
      removeDuplicateCornerPills(document);
      watchDownloadMask();
      applyCornerVisibility(
        cornerVisibility(pathname, search || location.search, location.hash, explicitCount(), foreignDialogOpen(), downloadPanelOpen())
      );
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(run);
    };
    const watchDownloadMask = () => {
      const mask = document.getElementById('ltrv-dl-mask');
      if (!mask || mask.dataset.cornerWatch === '1') return;
      mask.dataset.cornerWatch = '1';
      maskObs = new MutationObserver(schedule);
      maskObs.observe(mask, { attributes: true, attributeFilter: ['class'] });
    };
    const poke = () => {
      schedule();
      window.clearTimeout(late);
      late = window.setTimeout(schedule, 280);
    };
    schedule();
    const obs = new MutationObserver(schedule);
    obs.observe(document.body, { childList: true, subtree: true });
    document.addEventListener(SYNC_EVENT, schedule);
    document.addEventListener('click', poke);
    window.addEventListener('hashchange', schedule);
    window.addEventListener('popstate', schedule);
    return () => {
      obs.disconnect();
      maskObs?.disconnect();
      const mask = document.getElementById('ltrv-dl-mask');
      if (mask) delete mask.dataset.cornerWatch;
      document.removeEventListener(SYNC_EVENT, schedule);
      document.removeEventListener('click', poke);
      window.removeEventListener('hashchange', schedule);
      window.removeEventListener('popstate', schedule);
      window.clearTimeout(late);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [pathname, search]);

  return null;
}

/** 离开首页、打开分类/漫画等模块，或打开其他功能时藏起右下角三个按钮。 */
export function HideInjectedCorner() {
  return (
    <Suspense fallback={null}>
      <CornerWatcher />
    </Suspense>
  );
}
