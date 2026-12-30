'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Drawer } from './drawer';
import { useHideCornerActions } from './hide-corner';
import { detectInstalledClient, readInstalledClientFlags } from '@/lib/client-detect';
import {
  downloadClientFile,
  reopenDownloadedInstaller,
  type ClientDownloadProgress,
  type ClientDownloadResult,
} from '@/lib/client-download';
import {
  CLIENT_LATEST_VERSION,
  clientNeedsUpdate,
  preferredClientPackage,
  readClientVersion,
  supportsNativeClientUpdater,
  type ClientPackageId,
} from '@/lib/client-release';

const SHOW_CLIENT_EVENT = 'libretv:show-client-download';

interface ClientPackageInfo {
  id: ClientPackageId;
  platform: string;
  filename: string;
  label: string;
  hint: string;
  available: boolean;
  size: number;
  url: string;
  sha256?: string;
}

interface LatestClientResponse {
  version: string;
  packages: ClientPackageInfo[];
}

function detectInClient(): boolean {
  if (typeof window === 'undefined') return false;
  const flags = readInstalledClientFlags();
  return detectInstalledClient({
    ua: navigator.userAgent,
    hasTauri: flags.hasTauri,
    hasBridge: flags.hasBridge,
  });
}

function formatSize(bytes: number): string {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  if (bytes > 0) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return '';
}

function ProgressBar({ progress }: { progress: ClientDownloadProgress }) {
  return (
    <div className="card p-3 space-y-2" aria-live="polite">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-muted truncate">{progress.text}</span>
        <span className="font-semibold tabular-nums text-accent">{progress.percent}%</span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.percent}
        aria-label="客户端更新进度"
        className="h-2.5 w-full overflow-hidden rounded-full border border-line bg-chip"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
          style={{ width: `${progress.percent}%` }}
        />
      </div>
    </div>
  );
}

function resultSummary(result: ClientDownloadResult | null): string {
  if (!result) return '';
  if (result.mode === 'native') return '安装包已下载并通过校验，已直接拉起系统安装程序，请按提示完成安装。';
  if (result.mode === 'native-permission') {
    return '安装包已下载并通过校验。请在系统设置中开启「允许安装未知应用」，返回后会自动弹出安装界面。';
  }
  if (result.mode === 'external') {
    return '当前为旧版客户端（不支持应用内自动安装），已调起系统浏览器下载新版；请在浏览器下载完成后手动点击安装包升级（装上 0.1.3 后，以后更新到 100% 会自动弹出安装）。';
  }
  return '已交给浏览器开始下载。受浏览器安全限制，网页无法自动运行安装包；请在浏览器「下载记录」或通知栏等待下载完成后，点击安装包进行安装。';
}

export function requestShowClientDownload(): void {
  window.dispatchEvent(new CustomEvent(SHOW_CLIENT_EVENT));
}

export function ClientDownloadPanel({
  isOpen,
  onClose,
  heading,
}: {
  isOpen: boolean;
  onClose: () => void;
  heading?: string;
}) {
  useHideCornerActions(isOpen);
  return (
    <Drawer open={isOpen} onClose={onClose} title={heading || '下载客户端'} width="max-w-md">
      <ClientDownloadBody />
    </Drawer>
  );
}

export function ClientDownloadBody({ updateMode = false }: { updateMode?: boolean }) {
  const [latest, setLatest] = useState<LatestClientResponse | null>(null);
  const [error, setError] = useState('');
  const [activeId, setActiveId] = useState<ClientPackageId | null>(null);
  const [progress, setProgress] = useState<ClientDownloadProgress | null>(null);
  const [lastResult, setLastResult] = useState<ClientDownloadResult | null>(null);
  const [lastItem, setLastItem] = useState<ClientPackageInfo | null>(null);
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const inClient = detectInClient();
  const currentVersion = readClientVersion(ua);
  const preferred = preferredClientPackage(ua);
  const needsUpdate = clientNeedsUpdate({
    ua,
    inClient,
    latest: latest?.version || CLIENT_LATEST_VERSION,
  });

  useEffect(() => {
    let cancelled = false;
    fetch('/api/client/latest', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('无法读取客户端版本');
        return (await res.json()) as LatestClientResponse;
      })
      .then((data) => {
        if (!cancelled) setLatest(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '无法读取客户端版本');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const startDownload = useCallback(async (item: ClientPackageInfo) => {
    if (!item.available || activeId) return;
    setError('');
    setLastResult(null);
    setLastItem(item);
    setActiveId(item.id);
    const nativeCapable = inClient && supportsNativeClientUpdater(ua);
    // 仅 0.1.3+ 原生客户端才展示应用内实时进度条；浏览器和旧版客户端由系统下载管理器接管，绝不显示虚假进度条
    setProgress(nativeCapable ? { received: 0, total: item.size, percent: 0, text: '正在准备下载…' } : null);
    try {
      if (!item.url.startsWith('/api/client/download/')) throw new Error('安装包地址无效');
      const result = await downloadClientFile(item.url, item.filename, setProgress, item.sha256);
      setLastResult(result);
      if (result.mode === 'browser' || result.mode === 'external') {
        setProgress(null);
      }
    } catch (err) {
      setProgress(null);
      setError(err instanceof Error ? err.message : '下载失败');
    } finally {
      setActiveId(null);
    }
  }, [activeId, inClient, ua]);

  const packages = latest?.packages || [];
  const preferredItem = packages.find((item) => item.id === preferred);

  return (
    <div className="space-y-4 p-4">
      <div className="card p-3 space-y-1">
        <p className="text-sm text-content">
          {updateMode || needsUpdate ? '发现新版本，请更新客户端' : '下载 LibreTV 客户端'}
        </p>
        <p className="text-xs text-faint">
          最新版本 {latest?.version || CLIENT_LATEST_VERSION}
          {currentVersion ? ` · 当前 ${currentVersion}` : inClient ? ' · 当前版本未知' : ''}
        </p>
        <p className="text-xs text-muted">
          {inClient
            ? supportsNativeClientUpdater(ua)
              ? '更新进度会显示在应用内，下载到 100% 并校验通过后会自动拉起系统安装界面。'
              : '当前为旧版客户端，点更新后会调起系统浏览器下载新版；装上 0.1.3 后以后即可在应用内自动安装。'
            : '网页端受浏览器安全限制无法自动执行安装程序：点击下载后请在浏览器「下载记录」或通知栏查看进度，下完点击安装即可。'}
        </p>
      </div>

      {needsUpdate && preferredItem?.available && (
        <button
          type="button"
          className="w-full rounded-xl bg-accent px-3 py-2.5 text-sm font-medium text-on-accent disabled:opacity-60"
          disabled={Boolean(activeId)}
          onClick={() => void startDownload(preferredItem)}
        >
          {activeId ? '正在更新…' : '立即更新'}
        </button>
      )}

      {error && <p className="text-sm text-danger">{error}</p>}
      {progress && <ProgressBar progress={progress} />}
      {lastResult && !activeId && (
        <div className="card p-3 space-y-2">
          <p className="text-xs text-content leading-relaxed">{resultSummary(lastResult)}</p>
          {lastItem?.url && (lastResult.mode === 'native' || lastResult.mode === 'native-permission' || lastResult.mode === 'external') && (
            <button
              type="button"
              className="w-full rounded-lg border border-line px-3 py-1.5 text-xs text-content hover:bg-hover"
              onClick={() => void reopenDownloadedInstaller(lastResult.installerPath, lastItem.url)}
            >
              {lastResult.mode === 'external' ? '重新打开下载链接' : '重新拉起安装程序'}
            </button>
          )}
          {lastItem?.url && lastResult.mode === 'browser' && (
            <a
              href={lastItem.url}
              download={lastItem.filename}
              className="block w-full rounded-lg border border-line px-3 py-1.5 text-center text-xs text-accent hover:bg-hover"
            >
              未自动开始？点此直接下载 {lastItem.filename}
            </a>
          )}
        </div>
      )}

      <div className="space-y-2">
        {packages.map((item) => (
          <div key={item.id} className="card flex items-center justify-between gap-3 p-3">
            <div className="min-w-0">
              <p className="text-sm text-content">{item.label}</p>
              <p className="text-xs text-faint">
                {item.hint}
                {item.size ? ` · ${formatSize(item.size)}` : ''}
                {!item.available ? ' · 暂未上架' : ''}
              </p>
            </div>
            {!inClient && item.available ? (
              <a
                href={item.url}
                download={item.filename}
                onClick={() => {
                  setError('');
                  setProgress(null);
                  setLastItem(item);
                  setLastResult({ mode: 'browser' });
                }}
                className="shrink-0 rounded-lg bg-chip px-3 py-1.5 text-xs text-content hover:bg-hover"
              >
                下载
              </a>
            ) : (
              <button
                type="button"
                className="shrink-0 rounded-lg bg-chip px-3 py-1.5 text-xs text-content hover:bg-hover disabled:opacity-50"
                disabled={!item.available || Boolean(activeId)}
                onClick={() => void startDownload(item)}
              >
                {activeId === item.id ? '下载中' : '下载'}
              </button>
            )}
          </div>
        ))}
      </div>

      {!inClient && (
        <p className="text-xs text-faint">
          也可以打开 <Link href="/client" className="text-accent">客户端下载页</Link> 获取安装包。
        </p>
      )}
    </div>
  );
}

export function GlobalClientDownload() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onShow = () => setOpen(true);
    window.addEventListener(SHOW_CLIENT_EVENT, onShow);
    return () => window.removeEventListener(SHOW_CLIENT_EVENT, onShow);
  }, []);
  return <ClientDownloadPanel isOpen={open} onClose={() => setOpen(false)} />;
}

export function ClientUpdateBanner() {
  const [latest, setLatest] = useState<LatestClientResponse | null>(null);
  const [active, setActive] = useState(false);
  const [progress, setProgress] = useState<ClientDownloadProgress | null>(null);
  const [result, setResult] = useState<ClientDownloadResult | null>(null);
  const [error, setError] = useState('');
  const [inClient, setInClient] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  // 仅在挂载时拉取一次版本清单，避免 400ms 轮询反复请求 /api/client/latest
  useEffect(() => {
    let cancelled = false;
    fetch('/api/client/latest', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as LatestClientResponse) : null))
      .then((data) => {
        if (!cancelled && data) setLatest(data);
      })
      .catch(() => {
        /* 保持内置版本兜底 */
      });

    const probeClient = () => {
      if (detectInClient()) {
        setInClient(true);
        return true;
      }
      return false;
    };
    if (!probeClient()) {
      const timer = window.setInterval(() => {
        if (probeClient()) window.clearInterval(timer);
      }, 300);
      const stop = window.setTimeout(() => window.clearInterval(timer), 3000);
      return () => {
        cancelled = true;
        window.clearInterval(timer);
        window.clearTimeout(stop);
      };
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const current = useMemo(() => (ua ? readClientVersion(ua) : null), [ua]);
  const preferred = ua ? preferredClientPackage(ua) : 'windows-exe';
  const preferredItem = latest?.packages.find((item) => item.id === preferred);
  const visible = useMemo(
    () =>
      clientNeedsUpdate({
        ua,
        inClient,
        latest: latest?.version || CLIENT_LATEST_VERSION,
      }),
    [ua, inClient, latest]
  );

  const startUpdate = useCallback(async () => {
    if (!preferredItem?.available || active) return;
    setError('');
    setResult(null);
    setActive(true);
    const nativeCapable = supportsNativeClientUpdater(ua);
    setProgress(nativeCapable ? { received: 0, total: preferredItem.size, percent: 0, text: '正在准备更新…' } : null);
    try {
      if (!preferredItem.url.startsWith('/api/client/download/')) throw new Error('安装包地址无效');
      const res = await downloadClientFile(preferredItem.url, preferredItem.filename, setProgress, preferredItem.sha256);
      setResult(res);
      if (res.mode === 'browser' || res.mode === 'external') {
        setProgress(null);
      }
    } catch (err) {
      setProgress(null);
      setError(err instanceof Error ? err.message : '更新失败');
    } finally {
      setActive(false);
    }
  }, [active, preferredItem, ua]);

  if (!visible || !inClient || dismissed) return null;
  const nativeCapable = supportsNativeClientUpdater(ua);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="libretv-update-title"
        className="w-full max-w-md space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-2xl"
      >
        <h2 id="libretv-update-title" className="text-base font-semibold text-content">
          发现新版本 {latest?.version || CLIENT_LATEST_VERSION}
        </h2>
        <p className="text-sm text-muted">
          {current ? `当前版本 ${current}，` : '当前客户端版本较旧，'}
          {nativeCapable
            ? '点击即可在应用内下载校验并直接拉起系统覆盖安装。'
            : '点击后会交由系统下载新版安装包，下载完成后打开覆盖安装（升级到 0.1.3 后支持应用内直接安装）。'}
        </p>
        {progress && <ProgressBar progress={progress} />}
        {error && <p className="text-sm text-danger">{error}</p>}
        {result && !active && (
          <p className="text-sm text-content leading-relaxed">{resultSummary(result)}</p>
        )}
        {result && !active && preferredItem?.url && (
          <button
            type="button"
            className="w-full rounded-xl border border-line px-3 py-2 text-sm text-content hover:bg-hover"
            onClick={() => void reopenDownloadedInstaller(result.installerPath, preferredItem.url)}
          >
            {result.mode === 'external' ? '重新打开下载链接' : '重新拉起安装程序'}
          </button>
        )}
        <button
          type="button"
          className="w-full rounded-xl bg-accent px-3 py-2.5 text-sm font-medium text-on-accent disabled:opacity-60"
          disabled={active || !preferredItem?.available}
          onClick={() => void startUpdate()}
        >
          {active ? '正在更新…' : result ? '重新下载' : '立即更新'}
        </button>
        <button
          type="button"
          className="w-full rounded-xl border border-line px-3 py-2 text-sm text-muted"
          onClick={() => setDismissed(true)}
        >
          稍后
        </button>
      </div>
    </div>
  );
}
