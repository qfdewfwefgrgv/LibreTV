'use client';

import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { Header } from '@/components/header';
import { SiteFooter } from '@/components/site-footer';
import { Icon } from '@/components/icon';
import { BookmarkLibrary } from '@/components/bookmark-library';
import { WatchlistLibrary } from '@/components/watchlist-library';
import { SmartImage } from '@/components/smart-image';
import { EmptyState, LoadingState } from '@/components/states';
import { useAuth } from '@/components/auth';
import { useToast } from '@/components/toast';
import { useHideCornerActions } from '@/components/hide-corner';
import {
  db,
  getDownloadedFileBlob,
  listDownloadedFilesMeta,
  removeDownloadedFile,
  clearDownloadedFiles,
  removeFavorite,
  removeHistory,
  dismissFavoriteUpdate,
  upsertHistory,
  type DownloadEpisode,
  type DownloadedFileMeta,
} from '@/lib/db';
import {
  downloadAccountId,
  findAdjacentOfflineEpisode,
  getOfflineLibraryPlayback,
  groupDownloadedFiles,
  readOfflineSeriesFile,
  rememberOfflineSeriesFile,
} from '@/lib/download-storage';
import {
  checkFavoriteUpdates,
  describeFavoriteUpdates,
} from '@/lib/favorite-updates';
import { resolveSource, useAppStore } from '@/lib/store';
import { buildWatchUrl, cn, formatRelativeTime, formatTime } from '@/lib/utils';
import { formatRemarks } from '@/lib/remarks';
import {
  RECOMMEND_MIN_PERCENT,
  categoryFromText,
  recordWatchProgressSignal,
} from '@/lib/watch-cats';
import {
  OFFLINE_PROGRESS_EVENT,
  calcWatchPercent,
  offlineResumePosition,
  readOfflineFileProgress,
  writeOfflineFileProgress,
} from '@/lib/watch-progress';
import { recordMemory } from '@/lib/user-memory';

/**
 * /downloads 「我的片库」：把散落各处的本机数据收拢到一页——
 * 1. 已下载：下载完成并存入片库的整片（IndexedDB Blob），可直接回看 / 导出 / 删除；
 * 2. 收藏：点播影片收藏（VodFavorite），一键回到上次所在集；
 * 3. 历史：观看历史 + 续播进度条，点进去接着看。
 * 与既有口径一致：下载 / 收藏 / 历史属账号数据，未登录不展示内容只给登录入口。
 */

type TabKey = 'files' | 'favorites' | 'history' | 'bookmarks' | 'watchlist';

const TABS: { key: TabKey; label: string; icon: 'download' | 'film' | 'clock' | 'book' }[] = [
  { key: 'files', label: '已下载', icon: 'download' },
  { key: 'favorites', label: '收藏', icon: 'film' },
  { key: 'history', label: '观看历史', icon: 'clock' },
  { key: 'bookmarks', label: '片段书签', icon: 'book' },
  { key: 'watchlist', label: '稍后再看', icon: 'clock' },
];

function formatBytes(bytes: number): string {
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GB`;
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

export default function DownloadsPage() {
  return (
    <Suspense fallback={null}>
      <DownloadsContent />
    </Suspense>
  );
}

function DownloadsContent() {
  const { checked, verified, user, openLogin } = useAuth();
  const ownerId = downloadAccountId(verified, user);
  const watchlistLink = useSearchParams().get('tab') === 'watchlist';
  const [tabOverride, setTab] = useState<TabKey | null>(null);
  const selectedTab = tabOverride ?? (watchlistLink ? 'watchlist' : 'files');
  const tab = (selectedTab === 'bookmarks' || selectedTab === 'watchlist') && !ownerId ? 'files' : selectedTab;

  const favorites = useLiveQuery(() => db.favorites.orderBy('addedAt').reverse().toArray(), []);
  const history = useLiveQuery(() => db.history.orderBy('timestamp').reverse().limit(100).toArray(), []);

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-6 pb-28 md:pb-10">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h1 className="text-lg font-semibold text-content flex items-center gap-2">
            <Icon name="film" className="h-5 w-5 text-accent" />
            我的片库
          </h1>
        </div>

        {!checked ? <LoadingState /> : !verified ? (
          <div className="card p-8 text-center space-y-3">
            <p className="text-sm text-muted">登录后可查看本机的已下载影片、收藏与观看历史。</p>
            <button type="button" className="btn-primary btn-sm" onClick={() => openLogin()}>
              登录
            </button>
          </div>
        ) : (
          <>
            <div
              role="tablist"
              aria-label="片库分区"
              className="flex flex-wrap items-center gap-1 rounded-xl border border-line bg-card p-1 mb-4"
            >
              {TABS.filter((t) => (t.key !== 'bookmarks' && t.key !== 'watchlist') || ownerId).map((t) => {
                const active = tab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(t.key)}
                    className={cn(
                      'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-sm transition-colors',
                      active ? 'bg-chip text-accent font-medium' : 'text-muted hover:text-content'
                    )}
                  >
                    <Icon name={t.icon} className="hidden h-4 w-4 shrink-0 sm:block" />
                    <span className="whitespace-nowrap">{t.label}</span>
                  </button>
                );
              })}
            </div>

            {tab === 'files' && (
              ownerId ? <FilesTab key={ownerId} ownerId={ownerId} /> : (
                <div className="card p-8 text-center space-y-3">
                  <p className="text-sm text-muted">请登录个人账号查看已下载的影片。</p>
                  <button type="button" className="btn-primary btn-sm" onClick={openLogin}>登录</button>
                </div>
              )
            )}
            {tab === 'favorites' && <FavoritesTab favorites={favorites} />}
            {tab === 'history' && <HistoryTab history={history} />}
            {tab === 'bookmarks' && ownerId && <BookmarkLibrary key={ownerId} ownerId={ownerId} />}
            {tab === 'watchlist' && ownerId && <WatchlistLibrary key={ownerId} ownerId={ownerId} />}
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

// —— 已下载 ——

type PlayingFile = { id: string; url: string; title: string; filename: string; mime: string; episode?: DownloadEpisode };

function FilesTab({ ownerId }: { ownerId: string }) {
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const playId = searchParams.get('play') || '';
  const files = useLiveQuery(() => listDownloadedFilesMeta(ownerId), [ownerId]);
  const autoplayNext = useAppStore((store) => store.autoplayNext);
  useHideCornerActions(Boolean(files && files.length > 0));
  const [playing, setPlaying] = useState<PlayingFile | null>(null);
  const [query, setQuery] = useState('');
  const [playingProgress, setPlayingProgress] = useState<{ position: number; duration: number; percent: number }>({
    position: 0,
    duration: 0,
    percent: 0,
  });
  const [, setProgressTick] = useState(0);
  const activeFile = useRef<PlayingFile | null>(null);
  const playRequest = useRef(0);
  const handledPlayIdRef = useRef('');
  const mounted = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastSavedRef = useRef(0);

  useEffect(() => {
    const onProgress = () => setProgressTick((n) => n + 1);
    window.addEventListener(OFFLINE_PROGRESS_EVENT, onProgress);
    return () => window.removeEventListener(OFFLINE_PROGRESS_EVENT, onProgress);
  }, []);

  const syncOfflineSignal = useCallback((file: PlayingFile, position: number, duration: number) => {
    const saved = writeOfflineFileProgress(file.id, position, duration);
    setPlayingProgress({ position: saved.position, duration: saved.duration, percent: saved.percent });
    const cat = categoryFromText(undefined, file.episode?.title ?? file.title) ?? (file.episode ? 'tv' : 'movie');
    if (saved.percent >= RECOMMEND_MIN_PERCENT) {
      recordWatchProgressSignal({
        id: `offline:${file.id}`,
        title: file.episode?.title ?? file.title,
        category: cat,
        percent: saved.percent,
      });
    }
    if (saved.percent >= 5) {
      recordMemory({
        id: `watch:offline:${file.episode?.id ?? file.id}`,
        kind: 'watch',
        title: file.episode?.title ?? file.title,
        detail: `${file.episode ? `离线第 ${file.episode.index + 1} 集 · ` : '离线片库 · '}已看 ${saved.percent}%`,
        href: `/downloads?play=${encodeURIComponent(file.id)}`,
        percent: saved.percent,
        incrementCount: false,
      });
    }
  }, []);

  const releaseFile = useCallback(() => {
    const current = activeFile.current;
    if (!current) return;
    activeFile.current = null;
    const video = videoRef.current;
    if (video) {
      video.pause();
      if (video.currentTime > 3) {
        syncOfflineSignal(current, video.currentTime, Number.isFinite(video.duration) ? video.duration : 0);
      }
    }
    URL.revokeObjectURL(current.url);
  }, [syncOfflineSignal]);

  const closePlayer = () => {
    playRequest.current += 1;
    releaseFile();
    setPlaying(null);
    if (typeof window !== 'undefined' && window.location.search.includes('play=')) {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('play');
      window.history.replaceState(null, '', nextUrl.pathname + nextUrl.search);
    }
  };

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      playRequest.current += 1;
      releaseFile();
    };
  }, [releaseFile]);

  useEffect(() => {
    if (!playId || !files?.length) return;
    if (handledPlayIdRef.current === playId) return;
    const target = files.find((file) => file.id === playId);
    if (target) {
      handledPlayIdRef.current = playId;
      void onPlay(target);
    }
    // 只在首次带 ?play= 参数进入时自动开播一次，关闭后不再重复弹出播放框
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playId, files]);

  useEffect(() => {
    if (!playing || !videoRef.current) return;
    const isTs = /\.ts$/i.test(playing.filename) || playing.mime === 'video/mp2t';
    if (!isTs) return;
    let player: { destroy: () => void } | null = null;
    let cancelled = false;
    void import('mpegts.js').then((mod) => {
      const mpegts = mod.default;
      if (cancelled || !videoRef.current || !mpegts.isSupported()) return;
      const next = mpegts.createPlayer({ type: 'mpegts', url: playing.url, isLive: false });
      next.attachMediaElement(videoRef.current);
      next.load();
      void next.play();
      player = next;
    });
    return () => {
      cancelled = true;
      player?.destroy();
    };
  }, [playing]);

  if (!files) return <LoadingState />;

  if (files.length === 0) {
    return (
      <div className="card p-8 text-center space-y-2">
        <p className="text-sm text-content">片库里还没有已下载的影片</p>
        <p className="text-xs text-faint leading-relaxed">
          在 App 播放页点「下载本集」，下载完成后可回到这里播放。
          <br />
          手机 / 电脑浏览器还可以通过系统下载目录查看文件。
        </p>
        <Link href="/" className="btn-primary btn-sm inline-flex mt-2">
          去首页找片
        </Link>
      </div>
    );
  }

  const totalBytes = files.reduce((s, f) => s + (f.bytes || 0), 0);

  const onPlay = async (f: DownloadedFileMeta) => {
    const request = ++playRequest.current;
    try {
      const blob = await getDownloadedFileBlob(f.id, ownerId);
      if (playRequest.current !== request) return;
      if (!blob) throw new Error('文件缺失或不完整，请重新下载');
      releaseFile();
      lastSavedRef.current = 0;
      const file = {
        id: f.id,
        url: URL.createObjectURL(blob),
        title: f.title,
        filename: f.filename,
        mime: f.mime,
        episode: f.episode,
      };
      activeFile.current = file;
      const saved = readOfflineFileProgress(f.id);
      setPlayingProgress({ position: saved.position, duration: saved.duration, percent: saved.percent });
      setPlaying(file);
    } catch {
      if (playRequest.current === request) toast('无法读取影片，请检查文件或重新下载', 'error');
    }
  };

  const onExport = async (f: DownloadedFileMeta) => {
    const blob = await getDownloadedFileBlob(f.id, ownerId).catch(() => null);
    if (!mounted.current) return;
    if (!blob) {
      toast('无法读取影片，请检查文件或重新下载', 'error');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = f.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    toast(`《${f.title}》已交给浏览器下载`, 'success');
  };

  const onDelete = async (f: DownloadedFileMeta) => {
    closePlayer();
    try {
      await removeDownloadedFile(f.id, ownerId);
      toast(`《${f.title}》已从片库删除`, 'info');
    } catch {
      toast('删除失败，请重试', 'error');
    }
  };

  const onClear = async () => {
    if (!window.confirm(`确定删除片库里全部 ${files.length} 部影片？删除后不可恢复（不影响系统下载目录里的文件）。`)) return;
    closePlayer();
    try {
      await clearDownloadedFiles(ownerId);
      toast('片库已清空', 'info');
    } catch {
      toast('部分影片未能删除，请重试', 'error');
    }
  };

  const groups = groupDownloadedFiles(files);
  const search = query.trim().toLowerCase();
  const visibleGroups = groups.filter((group) => !search || group.title.toLowerCase().includes(search)
    || group.files.some((file) => file.title.toLowerCase().includes(search) || file.filename.toLowerCase().includes(search)));
  const episode = playing?.episode;
  const previousEpisode = episode ? findAdjacentOfflineEpisode(files, episode, -1) : undefined;
  const nextEpisode = episode ? findAdjacentOfflineEpisode(files, episode, 1) : undefined;

  const renderFile = (file: DownloadedFileMeta, insideSeries = false) => {
    const prog = readOfflineFileProgress(file.id);
    return (
      <li key={file.id} className={insideSeries ? 'border-t border-line px-3 py-2.5' : 'card p-3'}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-content">
              {insideSeries && file.episode ? `第 ${file.episode.index + 1} 集` : file.title}
            </p>
            <p className="mt-0.5 text-xs text-faint">
              {formatBytes(file.bytes)} · {new Date(file.createdAt).toLocaleString()}
              {prog.percent > 0 && (
                <span className="ml-1.5 text-accent font-medium">
                  · {prog.percent >= 100 ? '已看完 100%' : `已看 ${prog.percent}%`}
                </span>
              )}
            </p>
            {prog.percent > 0 && (
              <div className="mt-1.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-chip">
                <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${prog.percent}%` }} />
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" className="rounded bg-accent/15 px-2.5 py-1.5 text-xs font-medium text-accent" onClick={() => void onPlay(file)}>
              {prog.percent >= 100 ? '重看' : prog.position > 5 ? '续播' : '播放'}
            </button>
            <button type="button" className="rounded bg-chip px-2.5 py-1.5 text-xs text-content" onClick={() => void onExport(file)}>
              导出
            </button>
            <button
              type="button"
              aria-label={`删除 ${file.title}`}
              className="rounded bg-chip p-1.5 text-muted transition-colors hover:text-danger"
              onClick={() => void onDelete(file)}
            >
              <Icon name="trash" className="h-4 w-4" />
            </button>
          </div>
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-faint">
          共 {groups.length} 部 · {files.length} 个文件 · 占用 {formatBytes(totalBytes)}
        </p>
        <button
          type="button"
          className="shrink-0 rounded bg-chip px-2 py-1 text-xs text-danger transition-colors hover:bg-hover"
          onClick={() => void onClear()}
        >
          清空片库
        </button>
      </div>

      <input
        type="search"
        className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-content"
        aria-label="搜索已下载影片"
        placeholder="搜索片名或文件名"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {visibleGroups.length === 0 && (
        <EmptyState icon="download" title="没有匹配的影片" description="试试其他片名或文件名。" />
      )}
      <ul className="space-y-2">
        {visibleGroups.map((group) => {
          const first = group.files[0];
          if (!first.episode) return renderFile(first);
          const selected = getOfflineLibraryPlayback(group.files, readOfflineSeriesFile(ownerId, first.episode.id));
          if (!selected) return null;
          const { file, progress, episodeCount, completedEpisodes } = selected;
          const episodeNumber = (file.episode?.index ?? 0) + 1;
          const action = progress.percent >= 100 ? '从头重看'
            : progress.position > 5 ? `续播第 ${episodeNumber} 集` : `播放第 ${episodeNumber} 集`;
          return (
            <li key={group.key} className="card overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-3 pt-3">
                <p className="min-w-0 truncate text-sm font-medium text-content">{group.title}</p>
                <button type="button" className="btn-primary btn-sm shrink-0" onClick={() => void onPlay(file)}>
                  {action}
                </button>
              </div>
              <details>
                <summary className="cursor-pointer px-3 pb-3 pt-1.5 text-xs text-muted">
                  已下载 {episodeCount} 集{completedEpisodes > 0 && ` · 已看完 ${completedEpisodes} 集`}
                </summary>
                <ul>{group.files.map((file) => renderFile(file, true))}</ul>
              </details>
            </li>
          );
        })}
      </ul>

      {playing && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4"
          onClick={closePlayer}
        >
          <div className="w-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="min-w-0 truncate text-sm text-white">{playing.title}</p>
              <button
                type="button"
                className="shrink-0 rounded bg-white/10 px-3 py-1 text-xs text-white transition-colors hover:bg-white/20"
                onClick={closePlayer}
              >
                关闭
              </button>
            </div>
            <video
              key={playing.url}
              ref={videoRef}
              src={/\.ts$/i.test(playing.filename) || playing.mime === 'video/mp2t' ? undefined : playing.url}
              controls
              autoPlay
              playsInline
              onError={() => toast('设备暂时无法播放此文件，可导出后用本机播放器打开', 'error')}
              className="max-h-[75vh] w-full rounded-lg bg-black"
              onLoadedMetadata={(e) => {
                if (activeFile.current?.url !== playing.url) return;
                const v = e.currentTarget;
                const dur = Number.isFinite(v.duration) ? v.duration : 0;
                const pos = offlineResumePosition(readOfflineFileProgress(playing.id), dur);
                if (pos > 0) v.currentTime = pos;
                if (dur > 0) {
                  setPlayingProgress({ position: v.currentTime, duration: dur, percent: calcWatchPercent(v.currentTime, dur) });
                }
                if (playing.episode) {
                  rememberOfflineSeriesFile(ownerId, playing.episode.id, playing.id);
                }
              }}
              onPause={(e) => {
                const v = e.currentTarget;
                if (activeFile.current?.url === playing.url && v.currentTime > 3 && Number.isFinite(v.duration)) {
                  syncOfflineSignal(playing, v.currentTime, v.duration);
                }
              }}
              onEnded={(e) => {
                if (activeFile.current?.url !== playing.url) return;
                const dur = Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : playingProgress.duration;
                syncOfflineSignal(playing, dur || 1, dur || 1);
                if (autoplayNext && nextEpisode) void onPlay(nextEpisode);
              }}
              onTimeUpdate={(e) => {
                if (activeFile.current?.url !== playing.url) return;
                const v = e.currentTarget;
                const t = v.currentTime;
                const dur = Number.isFinite(v.duration) ? v.duration : 0;
                if (t > 3 && Math.abs(t - lastSavedRef.current) >= 4) {
                  lastSavedRef.current = t;
                  syncOfflineSignal(playing, t, dur);
                }
              }}
            />
            {(previousEpisode || nextEpisode) && (
              <div className="mt-2 flex justify-between gap-2">
                <button type="button" className="btn-ghost btn-sm text-white" disabled={!previousEpisode}
                  onClick={() => { if (previousEpisode) void onPlay(previousEpisode); }}>
                  上一集
                </button>
                <button type="button" className="btn-ghost btn-sm text-white" disabled={!nextEpisode}
                  onClick={() => { if (nextEpisode) void onPlay(nextEpisode); }}>
                  下一集
                </button>
              </div>
            )}
            {playingProgress.duration > 0 && (
              <div className="mt-2 rounded-lg bg-white/10 px-3 py-2 text-xs text-white/90">
                <div className="flex items-center justify-between gap-2">
                  <span>
                    已观看 <strong className="text-accent">{playingProgress.percent}%</strong>
                    <span className="ml-2 text-white/60">
                      {formatTime(playingProgress.position)} / {formatTime(playingProgress.duration)}
                    </span>
                  </span>
                  {playingProgress.percent >= RECOMMEND_MIN_PERCENT && (
                    <span className="text-[11px] text-white/70">已同步至「猜你喜欢」推荐</span>
                  )}
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/20">
                  <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${playingProgress.percent}%` }} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// —— 收藏 ——

/** 追更角标文案：完结剧显示「已完结」，连载剧显示「更新至 N 集」 */
function favoriteUpdateBadge(item: import('@/lib/db').FavoriteEntry): string {
  const count = Math.max(item.latestEpisodes ?? 0, item.totalEpisodes ?? 0);
  const remarks = formatRemarks(item.latestRemarks) || '';
  if (remarks === '已完结' || /^全\d+集$/.test(remarks)) return `已完结 · 共 ${count} 集`;
  return `有更新 · 更新至 ${count} 集`;
}

function FavoritesTab({ favorites }: { favorites: import('@/lib/db').FavoriteEntry[] | undefined }) {
  const { toast } = useToast();
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const [checking, setChecking] = useState(false);
  const [onlyUpdates, setOnlyUpdates] = useState(false);

  // 进入收藏页自动检查一轮（每个收藏 6 小时 TTL 内不重复打源站）
  useEffect(() => {
    let alive = true;
    void checkFavoriteUpdates({ force: false, max: 6 })
      .then((s) => {
        if (alive && s.updated.length > 0) toast(describeFavoriteUpdates(s.updated), 'success', { duration: 5000 });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [toast]);

  const runCheck = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const s = await checkFavoriteUpdates({ force: true });
      if (s.updated.length > 0) {
        const failed = s.failed > 0 ? `，另有 ${s.failed} 部暂时无法检查` : '';
        toast(`${describeFavoriteUpdates(s.updated)}${failed}`, 'success', { duration: 5000 });
      } else if (s.checked === 0 && s.failed > 0) {
        toast('检查失败：点播源暂时无法访问', 'error');
      } else if (s.failed > 0) {
        toast(`已检查 ${s.checked} 部，未发现新集。另有 ${s.failed} 部暂时无法检查`, 'warning');
      } else {
        toast(s.checked > 0 ? `已检查 ${s.checked} 部，暂无新集` : '没有可检查的收藏', 'info');
      }
    } catch {
      toast('检查更新失败，请稍后重试', 'error');
    } finally {
      setChecking(false);
    }
  };

  if (!favorites) return <LoadingState />;
  if (favorites.length === 0) {
    return (
      <EmptyState
        icon="film"
        title="还没有收藏的影片"
        description="在播放页点「收藏」，之后可以随时从片库回到上次看到的那一集。"
      />
    );
  }

  const lastCheckedAt = favorites.reduce((max, f) => Math.max(max, f.lastCheckedAt ?? 0), 0);
  const updatedFavorites = favorites.filter((favorite) => favorite.hasUpdate);
  const visibleFavorites = onlyUpdates ? updatedFavorites : favorites;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-faint">
          共 {favorites.length} 部
          {updatedFavorites.length > 0 ? ` · ${updatedFavorites.length} 部有更新` : ''}
          {lastCheckedAt > 0 ? ` · 上次检查 ${formatRelativeTime(lastCheckedAt)}` : ''}
        </p>
        <div className="flex flex-wrap gap-1">
          <button type="button" className={cn('btn-ghost btn-sm', onlyUpdates && 'text-accent')}
            aria-pressed={onlyUpdates} onClick={() => setOnlyUpdates((value) => !value)}>
            只看有更新
          </button>
          <button type="button" className="btn-ghost btn-sm" disabled={checking} onClick={() => void runCheck()}>
            {checking ? '检查中…' : '检查更新'}
          </button>
        </div>
      </div>

      {visibleFavorites.length === 0 && (
        <EmptyState icon="film" title="暂无待追更的收藏" description="可以检查更新，或切回全部收藏。" />
      )}
      <ul className="space-y-2">
        {visibleFavorites.map((item) => {
          const source = resolveSource({ customAPIs, envSources }, item.sourceKey, { url: item.sourceUrl });
          const href = buildWatchUrl({
            sourceKey: item.sourceKey,
            vodId: item.vodId,
            index: item.episodeIndex,
            title: item.title,
            sourceUrl: source?.url,
            detail: source?.detail,
          });
          const latestCount = Math.max(item.latestEpisodes ?? 0, item.totalEpisodes ?? 0);
          const latestIndex = Math.max(0, latestCount - 1);
          const firstNew = Math.min(latestIndex, Math.max(0, item.firstNewEpisodeIndex ?? latestIndex));
          const nextHref = buildWatchUrl({
            sourceKey: item.sourceKey,
            vodId: item.vodId,
            index: firstNew,
            title: item.title,
            sourceUrl: source?.url,
            detail: source?.detail,
          });
          return (
            <li key={item.id} className="rounded-xl border border-line bg-card p-3 transition-colors hover:bg-hover">
              <div className="flex items-center gap-3">
                <FavoriteThumb pic={item.pic} mode={imageProxyMode} proxy={customImageProxy} />
                <div className="min-w-0 flex-1">
                  <Link href={href} className="block">
                    <p className="truncate text-sm font-medium text-content hover:text-accent">{item.title}</p>
                  </Link>
                  <p className="mt-0.5 text-xs text-faint">
                    {item.totalEpisodes > 1 ? `共 ${item.totalEpisodes} 集 · 上次看到第 ${item.episodeIndex + 1} 集` : '单集影片'}
                    {' · '}收藏于 {formatRelativeTime(item.addedAt)}
                  </p>
                  {item.hasUpdate && (
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-medium text-accent">
                        {favoriteUpdateBadge(item)}
                      </span>
                      <Link href={nextHref} className="font-medium text-accent hover:underline">
                        追更第 {firstNew + 1} 集
                      </Link>
                      <button
                        type="button"
                        className="text-faint transition-colors hover:text-content"
                        onClick={() => {
                          void dismissFavoriteUpdate(item.sourceKey, item.vodId).then(() =>
                            toast(`已标记《${item.title}》的更新为已读`, 'info')
                          );
                        }}
                      >
                        标为已读
                      </button>
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <Link href={href} className="text-xs text-accent hover:underline">
                    继续观看
                  </Link>
                  <button
                    type="button"
                    aria-label={`取消收藏 ${item.title}`}
                    title="取消收藏"
                    className="rounded-full p-2 text-faint transition-colors hover:text-danger"
                    onClick={() => {
                      void removeFavorite(item.sourceKey, item.vodId).then(() => toast(`已取消收藏《${item.title}》`, 'info'));
                    }}
                  >
                    <Icon name="close" className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function FavoriteThumb({ pic, mode, proxy }: { pic?: string; mode: Parameters<typeof SmartImage>[0]['mode']; proxy?: string }) {
  const [failed, setFailed] = useState(false);
  if (pic && !failed) {
    return (
      <SmartImage
        url={pic}
        mode={mode}
        customProxy={proxy}
        alt=""
        className="h-14 w-10 shrink-0 rounded object-cover bg-chip"
        onExhausted={() => setFailed(true)}
      />
    );
  }
  return (
    <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded bg-chip">
      <Icon name="film" className="h-4 w-4 text-faint" />
    </div>
  );
}

// —— 观看历史（带续播） ——

function HistoryTab({ history }: { history: import('@/lib/db').HistoryEntry[] | undefined }) {
  const { toast } = useToast();
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);

  if (!history) return <LoadingState />;
  if (history.length === 0) {
    return <EmptyState icon="clock" title="暂无观看记录" description="看过的影片会自动记录在这里，并保留上次看到的位置。" />;
  }

  return (
    <ul className="space-y-2">
      {history.map((item) => {
        const source = resolveSource({ customAPIs, envSources }, item.sourceKey);
        const href = buildWatchUrl({
          sourceKey: item.sourceKey,
          vodId: item.vodId,
          index: item.episodeIndex,
          title: item.title,
          sourceUrl: source?.url,
          detail: source?.detail,
        });
        const percent = calcWatchPercent(item.playbackPosition, item.duration);
        const hasPercent = item.duration > 0 && percent > 0;
        const canResume = hasPercent && percent < 100;
        return (
          <li key={`${item.sourceKey}_${item.vodId}`} className="group relative">
            <Link
              href={href}
              onClick={() => {
                upsertHistory({ ...item, timestamp: Date.now() }).catch(() => {});
              }}
              className="block rounded-xl border border-line bg-card p-3 pr-11 transition-colors hover:bg-hover"
            >
              <div className="flex items-center gap-3">
                <FavoriteThumb pic={item.pic} mode={imageProxyMode} proxy={customImageProxy} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-content">{item.title}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-faint">
                    {item.totalEpisodes > 1 && <span>第 {item.episodeIndex + 1}/{item.totalEpisodes} 集</span>}
                    {hasPercent && (
                      <span className="text-accent font-medium">
                        · {percent >= 100 ? '已看完 100%' : `已看 ${percent}%`}（{formatTime(item.playbackPosition)}）
                      </span>
                    )}
                    <span>· {formatRelativeTime(item.timestamp)}</span>
                  </p>
                  {hasPercent && (
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-hover">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
                    </div>
                  )}
                </div>
                {canResume && <span className="shrink-0 text-xs text-accent">续播</span>}
              </div>
            </Link>
            <button
              type="button"
              aria-label={`删除 ${item.title} 的观看记录`}
              title="删除记录"
              className="absolute right-2 top-2 rounded-full p-2 text-faint transition-colors hover:text-danger"
              onClick={() => {
                void removeHistory(item.sourceKey, item.vodId).then(() => toast('已删除该记录', 'info'));
              }}
            >
              <Icon name="close" className="h-3.5 w-3.5" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
