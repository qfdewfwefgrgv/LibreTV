'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Drawer } from './drawer';
import { useHideCornerActions } from './hide-corner';
import {
  downloadClientFile,
  type ClientDownloadProgress,
} from '@/lib/client-download';
import {
  CLIENT_LATEST_VERSION,
  clientNeedsUpdate,
  preferredClientPackage,
  readClientVersion,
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
}

interface LatestClientResponse {
  version: string;
  packages: ClientPackageInfo[];
}

function detectInClient(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as Window & { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown };
  return Boolean(w.__TAURI__ || w.__TAURI_INTERNALS__ || /LibreTV\/\d/i.test(navigator.userAgent));
}

function formatSize(bytes: number): string {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  if (bytes > 0) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return '';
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
    setActiveId(item.id);
    setProgress({ received: 0, total: item.size, percent: 0, text: '准备下载…' });
    try {
      await downloadClientFile(item.url, item.filename, setProgress);
    } catch (err) {
      setError(err instanceof Error ? err.message : '下载失败');
    } finally {
      setActiveId(null);
    }
  }, [activeId]);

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
          下载进度会显示在本页。完成后打开安装包即可安装或覆盖更新。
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

      {progress && (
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
            aria-label="客户端下载进度"
            className="h-2.5 w-full overflow-hidden rounded-full border border-line bg-chip"
          >
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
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
            <button
              type="button"
              className="shrink-0 rounded-lg bg-chip px-3 py-1.5 text-xs text-content hover:bg-hover disabled:opacity-50"
              disabled={!item.available || Boolean(activeId)}
              onClick={() => void startDownload(item)}
            >
              {activeId === item.id ? '下载中' : '下载'}
            </button>
          </div>
        ))}
      </div>

      <p className="text-xs text-faint">
        也可以打开 <Link href="/client" className="text-accent">客户端下载页</Link> 查看进度。
      </p>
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
  const [visible, setVisible] = useState(false);
  const [latest, setLatest] = useState(CLIENT_LATEST_VERSION);

  useEffect(() => {
    const ua = navigator.userAgent;
    const inClient = detectInClient();
    fetch('/api/client/latest', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as LatestClientResponse) : null))
      .then((data) => {
        const version = data?.version || CLIENT_LATEST_VERSION;
        setLatest(version);
        setVisible(clientNeedsUpdate({ ua, inClient, latest: version }));
      })
      .catch(() => {
        setVisible(clientNeedsUpdate({ ua, inClient }));
      });
  }, []);

  const current = useMemo(
    () => (typeof navigator === 'undefined' ? null : readClientVersion(navigator.userAgent)),
    []
  );

  if (!visible) return null;
  return (
    <div className="fixed inset-x-0 top-0 z-40 border-b border-line bg-surface/95 px-4 py-2 text-sm text-content shadow-lg backdrop-blur-xl">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
        <p>
          客户端有新版本 {latest}
          {current ? `，当前 ${current}` : ''}
          。更新进度可在浏览器页面查看。
        </p>
        <Link
          href="/client?update=1"
          className="shrink-0 rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-on-accent"
        >
          立即更新
        </Link>
      </div>
    </div>
  );
}
