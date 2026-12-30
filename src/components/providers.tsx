'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { ToastProvider } from './toast';
import { AuthProvider } from './auth';
import { HideInjectedCorner } from './hide-corner';
import { CornerActions } from './corner-actions';
import { MobileNav } from './mobile-nav';
import { MobileDownloadPill } from './mobile-download-pill';
import { ThemeProvider } from './theme';
import { GlobalDownloadManager } from './download-manager';
import { ClientUpdateBanner, GlobalClientDownload } from './client-download';
import { CloudSyncBridge } from './cloud-sync';
import { useAppStore, hydrateLiveProbeResults } from '@/lib/store';
import { api, STATUS_QUERY_KEY } from '@/lib/client-api';
import { applyEnvPresets } from '@/lib/subscription-sync';
import { recordAssetDiagnostic, recordRuntimeDiagnostic, resumeDiagnosticUploads } from '@/lib/diagnostic-log';

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 60_000 },
        },
      })
  );

  useEffect(() => {
    const onError = (event: Event) => {
      if (event instanceof ErrorEvent && event.target === window) {
        recordRuntimeDiagnostic('runtime-error', event.error, {
          filename: event.filename, line: event.lineno, column: event.colno,
        });
      } else if (event.target instanceof HTMLScriptElement && event.target.src) {
        recordAssetDiagnostic(event.target.src);
      }
    };
    const onRejection = (event: PromiseRejectionEvent) => recordRuntimeDiagnostic('promise-error', event.reason);
    window.addEventListener('error', onError, true);
    window.addEventListener('unhandledrejection', onRejection);
    window.addEventListener('online', resumeDiagnosticUploads);
    resumeDiagnosticUploads();
    return () => {
      window.removeEventListener('error', onError, true);
      window.removeEventListener('unhandledrejection', onRejection);
      window.removeEventListener('online', resumeDiagnosticUploads);
    };
  }, []);

  // store 配置了 skipHydration：等挂载后再读 localStorage，
  // 保证 hydration 阶段客户端与服务端渲染结果一致。
  useEffect(() => {
    // 先等持久化状态恢复，再拉服务端下发数据：
    // 避免 setEnvSources/setLiveEnvSources 的勾选合并发生在 rehydrate 之前被覆盖
    Promise.resolve(useAppStore.persist.rehydrate())
      .then(() => {
        // 测活缓存从 IndexedDB 恢复（并顺带搬迁旧 localStorage 快照里的存量），
        // 与下方 /api/status 拉取互不依赖，失败静默
        void hydrateLiveProbeResults();
        // 拉取部署者通过 DEFAULT_SOURCES / DEFAULT_LIVE_SOURCES 预置的源（失败时静默忽略）
        // 与 AuthProvider 共用同一 query key，/api/status 全站只发一次
        return queryClient.fetchQuery({ queryKey: STATUS_QUERY_KEY, queryFn: () => api.status() });
      })
      .then((d) => {
        // 预置数据（DEFAULT_SOURCES / DEFAULT_LIVE_SOURCES / DEFAULT_SUBSCRIPTIONS）
        // 预置订阅要经鉴权接口拉取，首屏这次可能发生在登录之前而 401 静默失败；
        // 登录成功后由 AuthProvider 再调一次 applyEnvPresets 补齐（函数幂等）
        if (d) return applyEnvPresets(d);
      })
      .catch(() => {});
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <GlobalDownloadManager />
            <GlobalClientDownload />
            <ClientUpdateBanner />
            {/* 账号云同步 + 追更后台检查：登录后常驻，不渲染任何 UI */}
            <CloudSyncBridge />
            {children}
            <CornerActions />
            <MobileNav />
            {/* 手机端常驻下载浮标：底栏在播放页隐藏，靠它随时能点开下载管理看进度 */}
            <MobileDownloadPill />
            <HideInjectedCorner />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
