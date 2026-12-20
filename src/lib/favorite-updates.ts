'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { api } from './client-api';
import {
  applyFavoriteCheck,
  db,
  markFavoriteChecked,
  type FavoriteUpdateInfo,
} from './db';
import { resolveSource, useAppStore } from './store';

/**
 * 追剧更新检查：
 * - 逐个收藏调用 /api/detail 拿源站最新集数，比已知集数多即标记「有更新」；
 * - 每个收藏 6 小时内只自动检查一次（按 lastCheckedAt 节流），失败也记录检查时间避免反复打源站；
 * - 自动检查全局 30 分钟最多跑一次（进页面/切回前台不会每次都打源站）；
 * - 用户主动点「检查更新」时 force=true 跳过 TTL。
 */

const AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const CHECK_TTL_MS = 6 * 60 * 60 * 1000;
const LAST_AUTO_KEY = 'libretv-fav-check-auto';
const DEFAULT_MAX_PER_RUN = 20;
const CONCURRENCY = 3;

export interface FavoriteCheckSummary {
  /** 成功拿到详情的数量 */
  checked: number;
  /** 源不存在或请求失败的数量 */
  failed: number;
  /** 本次发现集数增长的条目 */
  updated: FavoriteUpdateInfo[];
  /** 本次是否真的执行了检查（被节流/无收藏时为 false） */
  ran: boolean;
}

function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function lsSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 隐私模式忽略 */
  }
}

async function runPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor++;
      if (index >= items.length) return;
      await worker(items[index]);
    }
  });
  await Promise.all(runners);
}

export async function checkFavoriteUpdates(opts?: {
  force?: boolean;
  max?: number;
}): Promise<FavoriteCheckSummary> {
  const force = Boolean(opts?.force);
  const max = opts?.max ?? DEFAULT_MAX_PER_RUN;
  const all = await db.favorites.toArray();
  const now = Date.now();
  const due = all
    .filter((f) => force || !f.lastCheckedAt || now - f.lastCheckedAt >= CHECK_TTL_MS)
    // 优先检查最久没查过的
    .sort((a, b) => (a.lastCheckedAt ?? 0) - (b.lastCheckedAt ?? 0))
    .slice(0, max);

  const summary: FavoriteCheckSummary = { checked: 0, failed: 0, updated: [], ran: true };
  if (due.length === 0) return summary;

  const store = useAppStore.getState();
  await runPool(due, CONCURRENCY, async (fav) => {
    const source = resolveSource(store, fav.sourceKey, fav.sourceUrl ? { url: fav.sourceUrl } : undefined);
    if (!source) {
      summary.failed++;
      await markFavoriteChecked(fav.id, Date.now());
      return;
    }
    try {
      const detail = await api.detail(fav.vodId, source);
      summary.checked++;
      const episodes = detail.episodes.length;
      if (episodes > 0) {
        const info = await applyFavoriteCheck(fav.sourceKey, fav.vodId, episodes, detail.videoInfo?.remarks);
        if (info?.grew) summary.updated.push(info);
      } else {
        await markFavoriteChecked(fav.id, Date.now());
      }
    } catch {
      summary.failed++;
      await markFavoriteChecked(fav.id, Date.now());
    }
  });
  return summary;
}

/** 后台自动检查（全局 30 分钟节流）；没有收藏或未到间隔时返回 null */
export async function maybeAutoCheckFavoriteUpdates(): Promise<FavoriteCheckSummary | null> {
  if (typeof window === 'undefined') return null;
  const last = Number(lsGet(LAST_AUTO_KEY) || '0');
  if (Date.now() - last < AUTO_CHECK_INTERVAL_MS) return null;
  if ((await db.favorites.count()) === 0) return null;
  lsSet(LAST_AUTO_KEY, String(Date.now()));
  return checkFavoriteUpdates();
}

/** 有更新的收藏数量（顶栏/底栏红点用） */
export function useFavoriteUpdateCount(): number {
  const count = useLiveQuery(() => db.favorites.filter((f) => Boolean(f.hasUpdate)).count(), []);
  return count ?? 0;
}

/** 把更新列表拼成一句提示文案 */
export function describeFavoriteUpdates(updated: FavoriteUpdateInfo[]): string {
  if (updated.length === 0) return '';
  const names = updated.slice(0, 2).map((u) => `《${u.title}》更新至 ${u.latestEpisodes} 集`);
  return updated.length > 2 ? `${names.join('、')} 等 ${updated.length} 部有更新` : names.join('、');
}
