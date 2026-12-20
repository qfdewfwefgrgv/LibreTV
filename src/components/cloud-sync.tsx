'use client';

import { useEffect } from 'react';
import { useAuth } from './auth';
import { useToast } from './toast';
import { setSyncIdentity, startCloudSyncWatchers, syncNow } from '@/lib/cloud-sync';
import { describeFavoriteUpdates, maybeAutoCheckFavoriteUpdates } from '@/lib/favorite-updates';

/**
 * 云同步桥接组件（挂在 AuthProvider 内、全站常驻）：
 * - 启动本地变更/设置变更/回前台监听；
 * - 登录后设置同步身份并立刻同步一次，随后做一次后台追更检查；
 * - 退出登录或访客身份时停用同步（本地数据保留）。
 */
export function CloudSyncBridge() {
  const { checked, verified, user } = useAuth();
  const { toast } = useToast();

  useEffect(() => {
    startCloudSyncWatchers();
  }, []);

  useEffect(() => {
    if (!checked) return;
    if (!verified || !user || user.role === 'guest') {
      setSyncIdentity(null);
      return;
    }
    setSyncIdentity({ userId: user.sub, role: user.role });
    let cancelled = false;
    void (async () => {
      await syncNow();
      if (cancelled) return;
      // 同步完成后再检查追更：此时收藏列表已是服务端合并后的最新状态
      const summary = await maybeAutoCheckFavoriteUpdates();
      if (!cancelled && summary && summary.updated.length > 0) {
        toast(describeFavoriteUpdates(summary.updated), 'success', { duration: 5000 });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [checked, verified, user, toast]);

  return null;
}
