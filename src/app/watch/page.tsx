'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
// 播放器（artplayer + hls.js）按需加载：拆出独立 chunk，不占首屏 First Load JS
const PlayerShell = dynamic(() => import('@/components/player-shell').then((m) => m.PlayerShell), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center">
      <Spinner size="lg" />
    </div>
  ),
});
import { EmptyState, LoadingState, Spinner } from '@/components/states';
import { DoubanCard } from '@/components/video-card';
import { SwitchSourceModal } from '@/components/switch-source';
import { enqueueDownload, enqueueDownloadBatch, requestShowDownloadManager, type AddDownloadPayload } from '@/components/download-manager';
import { BatchDownloadOptionsDialog, DownloadOptionsDialog } from '@/components/download-options-dialog';
import { useAuth } from '@/components/auth';
import { useToast } from '@/components/toast';
import { Icon } from '@/components/icon';
import type { PlayerPositionControls } from '@/components/player-shell';
import { WatchBookmarks } from '@/components/watch-bookmarks';
import { LocalSubtitleControls } from '@/components/local-subtitle-controls';
import { watchBookmarkKey } from '@/lib/watch-bookmarks';
import { resolveSource, useAppStore } from '@/lib/store';
import { qualityKey } from '@/lib/quality';
import {
  clearProgress,
  progressKeyOf,
  saveProgress,
  updateHistoryProgress,
  upsertHistory,
  addFavorite,
  removeFavorite,
  isFavorited,
  applyFavoriteCheck,
  db,
} from '@/lib/db';
import { cn, formatTime } from '@/lib/utils';
import {
  CATEGORY_TARGETS,
  RECOMMEND_MIN_PERCENT,
  categoryFromText,
  recordWatchProgressSignal,
} from '@/lib/watch-cats';
import { calcWatchPercent } from '@/lib/watch-progress';
import {
  readSkipPref,
  saveSkipPref,
  watchSkipSeriesKey,
  type WatchSkipPref,
} from '@/lib/watch-skip';
import {
  SLEEP_PRESET_MINUTES,
  SLEEP_TIMER_OFF,
  createCountdownTimer,
  createEndOfEpisodeTimer,
  dispatchPlayerAction,
  formatSleepBadge,
  isSleepTimerExpired,
  type SleepTimerState,
} from '@/lib/sleep-timer';
import { recordMemory } from '@/lib/user-memory';
import { downloadAccountId } from '@/lib/download-storage';

/**
 * 播放页（唯一入口，替代旧版 watch.html → player.html 跳转链）。
 * 状态全部由 URL 驱动：/watch?source=xx&id=..&index=..&title=..
 * 集数列表由服务端详情接口获取；进度与历史走 IndexedDB。
 */
export default function WatchPage() {
  return (
    <Suspense>
      <WatchContent />
    </Suspense>
  );
}

function WatchContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const store = useAppStore();

  const sourceKey = searchParams.get('source') || '';
  const vodId = searchParams.get('id') || '';
  const directUrl = searchParams.get('url') || '';
  const titleParam = searchParams.get('title') || '';
  const bookmarkParam = searchParams.get('bookmark');
  const parsedBookmark = bookmarkParam && /^\d+$/.test(bookmarkParam) ? Number(bookmarkParam) : null;
  const bookmarkStart = parsedBookmark !== null && Number.isSafeInteger(parsedBookmark) ? parsedBookmark : undefined;
  const switchAt = searchParams.get('switchAt');
  const switchSeconds = switchAt === null ? NaN : Number(switchAt);
  const switchStart = Number.isFinite(switchSeconds) && switchSeconds >= 0 ? switchSeconds : undefined;
  const indexParam = parseInt(searchParams.get('index') || '0', 10) || 0;

  const [reversed, setReversed] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [localSubtitle, setLocalSubtitle] = useState<{ episode: string; vtt: string }>();
  const [downloadRequest, setDownloadRequest] = useState<AddDownloadPayload | null>(null);
  const [batchScope, setBatchScope] = useState<string | null>(null);
  const [batchSelection, setBatchSelection] = useState<number[]>([]);
  const [batchOptionsOpen, setBatchOptionsOpen] = useState(false);
  const [skipPanelOpen, setSkipPanelOpen] = useState(false);
  const [skipPref, setSkipPref] = useState<WatchSkipPref>({ introSec: 0, outroSec: 0, updatedAt: 0 });
  const [sleepPanelOpen, setSleepPanelOpen] = useState(false);
  const [sleepTimer, setSleepTimer] = useState<SleepTimerState>(SLEEP_TIMER_OFF);
  const [sleepNow, setSleepNow] = useState(() => Date.now());
  const { toast } = useToast();
  /** 当前集实时观看进度（用于展示已观看百分比进度条与触发按百分比推荐） */
  const [watchProgress, setWatchProgress] = useState<{ position: number; duration: number; percent: number }>({
    position: 0,
    duration: 0,
    percent: 0,
  });
  // 下载 / 收藏 / 观看记录属于账号数据，未登录不提供入口
  const { verified, user } = useAuth();
  const positionControlsRef = useRef<PlayerPositionControls | null>(null);

  const source = resolveSource(store, sourceKey, {
    url: searchParams.get('sourceUrl') || undefined,
    detail: searchParams.get('detail') || undefined,
  });

  // 详情查询：无 id（纯直连链接分享）时跳过
  const detailQuery = useQuery({
    queryKey: ['detail', sourceKey, vodId, source?.url],
    queryFn: ({ signal }) => api.detail(vodId, source!, signal),
    enabled: Boolean(source && vodId),
    staleTime: 5 * 60_000,
  });

  const episodes = useMemo(() => detailQuery.data?.episodes ?? [], [detailQuery.data]);
  const videoTitle = titleParam || detailQuery.data?.videoInfo?.title || '未知视频';
  const downloadOwner = downloadAccountId(verified, user);
  const seriesDownloadId = source && vodId ? JSON.stringify([sourceKey, source.url, vodId]) : '';
  const batchIdentity = downloadOwner && seriesDownloadId && episodes.length > 1
    ? JSON.stringify([downloadOwner, seriesDownloadId]) : null;
  const selectingEpisodes = Boolean(batchIdentity && batchScope === batchIdentity);

  useEffect(() => {
    setBatchScope(null);
    setBatchSelection([]);
    setBatchOptionsOpen(false);
  }, [batchIdentity]);

  // 当前播放地址：优先取剧集列表中的当前集，其次直连 URL 参数
  const currentUrl = useMemo(() => {
    if (episodes.length > 0) {
      const idx = Math.min(Math.max(indexParam, 0), episodes.length - 1);
      return episodes[idx] || directUrl;
    }
    return directUrl;
  }, [episodes, indexParam, directUrl]);

  const seriesSkipKey = useMemo(() => watchSkipSeriesKey(sourceKey, vodId), [sourceKey, vodId]);

  useEffect(() => {
    setSkipPref(readSkipPref(seriesSkipKey));
    setSkipPanelOpen(false);
  }, [seriesSkipKey]);

  const updateSkip = useCallback(
    (introSec: number, outroSec: number) => {
      if (!seriesSkipKey) return;
      setSkipPref(saveSkipPref(seriesSkipKey, introSec, outroSec));
    },
    [seriesSkipKey]
  );

  const currentIndex = useMemo(() => {
    if (episodes.length > 0) return Math.min(Math.max(indexParam, 0), episodes.length - 1);
    return indexParam;
  }, [episodes, indexParam]);
  useEffect(() => {
    setDownloadRequest(null);
    setWatchProgress({ position: 0, duration: 0, percent: 0 });
  }, [currentUrl, sourceKey, vodId, currentIndex]);
  const bookmarkOwner = verified && user?.role !== 'guest' ? user?.sub : undefined;
  const subtitleEpisode = JSON.stringify([sourceKey, vodId, currentIndex, currentUrl]);
  useEffect(() => { setLocalSubtitle(undefined); }, [subtitleEpisode]);
  const bookmarkKey = bookmarkOwner && sourceKey && vodId && episodes[currentIndex]
    ? watchBookmarkKey(bookmarkOwner, sourceKey, vodId, currentIndex) : null;

  const goEpisode = useCallback(
    (index: number) => {
      const sp = new URLSearchParams(searchParams.toString());
      sp.set('index', String(index));
      sp.set('url', episodes[index] || directUrl);
      sp.delete('position');
      sp.delete('switchAt');
      sp.delete('bookmark');
      router.replace(`/watch?${sp.toString()}`, { scroll: false });
    },
    [router, searchParams, episodes, directUrl]
  );

  const detectedCategory = useMemo(
    () =>
      categoryFromText(
        detailQuery.data?.videoInfo?.typeName,
        videoTitle,
        detailQuery.data?.videoInfo?.desc
      ) ?? (episodes.length > 1 ? 'tv' : 'movie'),
    [detailQuery.data?.videoInfo?.typeName, detailQuery.data?.videoInfo?.desc, videoTitle, episodes.length]
  );

  // 进度恢复优先级：URL position 参数 > IndexedDB 记录
  const getRestorePosition = useCallback(async () => {
    const urlPos = parseInt(searchParams.get('position') || '0', 10) || 0;
    if (urlPos > 0) return urlPos;
    if (!vodId) return 0;
    const entry = await db.progress.get(progressKeyOf(sourceKey, vodId, currentIndex));
    return entry?.position ?? 0;
  }, [searchParams, sourceKey, vodId, currentIndex]);

  // 写入观看历史（进入页面即记录，进度后续增量更新）
  useEffect(() => {
    if (!sourceKey || !currentUrl) return;
    const timer = setTimeout(() => {
      upsertHistory({
        sourceKey,
        sourceUrl: source?.url,
        vodId: vodId || currentUrl,
        title: videoTitle,
        pic: detailQuery.data?.videoInfo?.cover,
        episodeIndex: currentIndex,
        totalEpisodes: episodes.length,
        playbackPosition: 0,
        duration: 0,
        timestamp: Date.now(),
      }).catch(() => {});
      recordMemory({
        id: `watch:${sourceKey}:${vodId || currentUrl}`,
        kind: 'watch',
        title: videoTitle,
        detail: episodes.length > 1 ? `第 ${currentIndex + 1} / ${episodes.length} 集` : '在线观看',
        tag: CATEGORY_TARGETS[detectedCategory].label,
        href: `/watch?${searchParams.toString()}`,
      });
    }, 2000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey, vodId, currentIndex, videoTitle, currentUrl]);

  // 播放中与暂停时的进度落盘逻辑一致，共用同一回调；同时更新已观看百分比并记录类型偏好信号
  const handleProgress = useCallback(
    (position: number, duration: number) => {
      const percent = calcWatchPercent(position, duration);
      if (duration > 0) {
        setWatchProgress({ position, duration, percent });
      }
      if (vodId) {
        saveProgress(sourceKey, vodId, currentIndex, position, duration).catch(() => {});
        updateHistoryProgress(sourceKey, vodId, currentIndex, position, duration).catch(() => {});
      }
      if (percent >= RECOMMEND_MIN_PERCENT) {
        recordWatchProgressSignal({
          id: `${sourceKey}:${vodId || currentUrl}:${currentIndex}`,
          title: videoTitle,
          category: detectedCategory,
          percent,
        });
      }
      if (duration > 0 && percent >= 5) {
        recordMemory({
          id: `watch:${sourceKey}:${vodId || currentUrl}`,
          kind: 'watch',
          title: videoTitle,
          detail: `${episodes.length > 1 ? `第 ${currentIndex + 1} 集 · ` : ''}已看 ${percent}%`,
          tag: CATEGORY_TARGETS[detectedCategory].label,
          href: `/watch?${searchParams.toString()}`,
          percent,
          incrementCount: false,
        });
      }
    },
    [sourceKey, vodId, currentIndex, currentUrl, videoTitle, detectedCategory, episodes.length, searchParams]
  );

  // 自动连播的 800ms 延迟切集要在卸载时取消，避免离开页面后跳转
  const autoNextTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (autoNextTimer.current) clearTimeout(autoNextTimer.current);
  }, []);

  // 睡眠定时倒计时：每秒刷新剩余时间，到期自动暂停播放
  useEffect(() => {
    if (sleepTimer.mode !== 'countdown' || !sleepTimer.endsAt) return;
    setSleepNow(Date.now());
    const id = setInterval(() => {
      const now = Date.now();
      setSleepNow(now);
      if (isSleepTimerExpired(sleepTimer, now)) {
        clearInterval(id);
        setSleepTimer(SLEEP_TIMER_OFF);
        dispatchPlayerAction({ type: 'pause', reason: '🌙 睡眠定时时间到，已自动暂停' });
        toast('睡眠定时时间到，已自动暂停播放', 'info');
      }
    }, 1000);
    return () => clearInterval(id);
  }, [sleepTimer, toast]);

  const handleEnded = useCallback(() => {
    setWatchProgress((prev) => ({
      position: prev.duration || prev.position,
      duration: prev.duration,
      percent: 100,
    }));
    recordWatchProgressSignal({
      id: `${sourceKey}:${vodId || currentUrl}:${currentIndex}`,
      title: videoTitle,
      category: detectedCategory,
      percent: 100,
    });
    if (vodId) {
      clearProgress(sourceKey, vodId, currentIndex).catch(() => {});
      if (watchProgress.duration > 0) {
        updateHistoryProgress(sourceKey, vodId, currentIndex, watchProgress.duration, watchProgress.duration).catch(() => {});
      }
    }
    if (sleepTimer.mode === 'end_of_episode') {
      setSleepTimer(SLEEP_TIMER_OFF);
      toast('本集已播完，睡眠定时已自动停止连播', 'info');
      return;
    }
    if (store.autoplayNext && currentIndex < episodes.length - 1) {
      autoNextTimer.current = setTimeout(() => goEpisode(currentIndex + 1), 800);
    }
  }, [
    store.autoplayNext,
    currentIndex,
    episodes.length,
    goEpisode,
    sourceKey,
    vodId,
    currentUrl,
    videoTitle,
    detectedCategory,
    watchProgress.duration,
    sleepTimer.mode,
    toast,
  ]);

  // Alt+←/→ 集数切换快捷键
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.key === 'ArrowLeft' && currentIndex > 0) {
        e.preventDefault();
        goEpisode(currentIndex - 1);
      } else if (e.key === 'ArrowRight' && currentIndex < episodes.length - 1) {
        e.preventDefault();
        goEpisode(currentIndex + 1);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [currentIndex, episodes.length, goEpisode]);

  // —— 收藏（仅登录可见入口）：收藏只存定位信息，进 /downloads 的「收藏」分区 ——
  // 放在「点播源不存在」的提前 return 之前：hooks 不能落在条件分支后面。
  const [favorited, setFavorited] = useState(false);
  useEffect(() => {
    if (!vodId) {
      setFavorited(false);
      return;
    }
    let alive = true;
    void isFavorited(sourceKey, vodId).then((v) => {
      if (alive) setFavorited(v);
    });
    return () => {
      alive = false;
    };
  }, [sourceKey, vodId]);

  // 打开不同集数时保存收藏的续播位置，同时核对源站集数。
  const favCheckSigRef = useRef('');
  useEffect(() => {
    if (!verified || !favorited || !vodId || !detailQuery.data) {
      favCheckSigRef.current = '';
      return;
    }
    const count = detailQuery.data.episodes.length;
    if (count <= 0) return;
    const remarks = detailQuery.data.videoInfo?.remarks;
    const sig = JSON.stringify([sourceKey, vodId, count, currentIndex, remarks]);
    if (favCheckSigRef.current === sig) return;
    favCheckSigRef.current = sig;
    void applyFavoriteCheck(sourceKey, vodId, count, remarks, currentIndex).catch(() => {
      if (favCheckSigRef.current === sig) favCheckSigRef.current = '';
    });
  }, [verified, favorited, vodId, detailQuery.data, sourceKey, currentIndex]);

  const orderedEpisodes = reversed ? [...episodes].map((_, i) => episodes.length - 1 - i) : episodes.map((_, i) => i);
  const selectedIndices = new Set(batchSelection.filter((index) => Boolean(episodes[index])));

  // 「猜你喜欢」：按当前这部片的类型推一批同类型的豆瓣条目，换片看时那栏跟着变。
  // 类型从详情接口的 typeName/area 加片名关键词判断，判断不出就退回「热门」。
  const likes = useMemo(
    () => pickGenre(detailQuery.data?.videoInfo, videoTitle, episodes.length),
    [detailQuery.data, videoTitle, episodes.length]
  );
  const similar = useQuery({
    queryKey: ['likes', likes.type, likes.tag],
    queryFn: ({ signal }) => api.douban(likes.type, likes.tag, 0, 12, signal),
    // 同类型的结果短时间内不会变，缓存久一点，省得每次进播放页都打豆瓣
    staleTime: 30 * 60_000,
    enabled: store.doubanEnabled && Boolean(videoTitle),
  });

  if (!source) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="text-center max-w-md">
          <h1 className="text-content font-medium mb-2">点播源不存在</h1>
          <p className="text-sm text-muted mb-4">
            该视频来自点播源「{sourceKey}」，但它可能已被删除。请在设置中重新添加后重试。
          </p>
          <Link href="/" className="btn-primary">返回首页</Link>
        </div>
      </div>
    );
  }

  const handleDownloadClick = () => {
    if (!currentUrl) return;
    // 仅登录用户可下载：入口已在渲染处隐藏，这里再兜一层，
    // 防止注入脚本或旧页面残留按钮绕过（服务器 /api/proxy?dl=1 同样要求登录）。
    if (!verified) return;
    setDownloadRequest({
      url: currentUrl,
      // 多集才带集数后缀；单集影片（含电影）文件名就是纯标题
      title: `${videoTitle}${episodes.length > 1 ? ` 第${currentIndex + 1}集` : ''}`,
      format: 'MP4',
      episode: seriesDownloadId && episodes.length > 1 ? {
        id: seriesDownloadId,
        title: videoTitle,
        index: currentIndex,
      } : undefined,
    });
    // 「已加入下载队列」由 DownloadManager 在真正入队后提示：
    // 这里先提示的话，用户随后取消保存位置会出现「已加入→已取消」的矛盾
  };

  const handleFavoriteClick = () => {
    if (!verified || !vodId) return;
    if (favorited) {
      void removeFavorite(sourceKey, vodId).then(() => setFavorited(false));
    } else {
      void addFavorite({
        sourceKey,
        sourceUrl: source?.url,
        vodId,
        title: videoTitle,
        pic: detailQuery.data?.videoInfo?.cover,
        episodeIndex: currentIndex,
        totalEpisodes: episodes.length,
      }).then(() => setFavorited(true));
    }
  };

  return (
    <div className="watch-page-root min-h-screen flex flex-col overflow-x-hidden">
      {verified && downloadRequest?.url === currentUrl && (
        <DownloadOptionsDialog
          request={downloadRequest}
          onClose={() => setDownloadRequest(null)}
          onStart={(option) => {
            enqueueDownload({ ...downloadRequest, ...option });
            setDownloadRequest(null);
          }}
        />
      )}
      {selectingEpisodes && batchOptionsOpen && downloadOwner && selectedIndices.size > 0 && (
        <BatchDownloadOptionsDialog
          count={selectedIndices.size}
          onClose={() => setBatchOptionsOpen(false)}
          onStart={(preferredHeight, destination) => {
            enqueueDownloadBatch({
              ownerId: downloadOwner,
              destination,
              preferredHeight,
              episodes: [...selectedIndices].sort((a, b) => a - b).map((index) => ({
                url: episodes[index],
                title: `${videoTitle} 第${index + 1}集`,
                episode: { id: seriesDownloadId, title: videoTitle, index },
              })),
            });
            setBatchOptionsOpen(false);
            setBatchScope(null);
            setBatchSelection([]);
          }}
        />
      )}
      <header className="watch-header sticky top-0 z-40 bg-surface/90 backdrop-blur border-b border-line">
        <div className="watch-header-inner max-w-7xl mx-auto px-4 h-14 flex items-center gap-3">
          <BackButton />
          <HomeButton />
          <div className="watch-heading min-w-0 flex-1">
            <h1 className="text-sm font-medium text-content truncate">{videoTitle}</h1>
            <p className="text-xs text-faint truncate">
              {source.name}
              {episodes.length > 0 && ` · ${detailQuery.data?.episodeLabels?.[currentIndex] || `第 ${currentIndex + 1}/${episodes.length} 集`}`}
            </p>
          </div>
          <div className="watch-head-actions ml-auto hidden sm:flex items-center gap-2 shrink-0">
            {verified && (
              <button className="btn-ghost btn-sm whitespace-nowrap" onClick={handleDownloadClick}>
                下载本集
              </button>
            )}
            {verified && (
              <button
                className="btn-ghost btn-sm whitespace-nowrap"
                aria-pressed={favorited}
                onClick={handleFavoriteClick}
              >
                {favorited ? '已收藏' : '收藏'}
              </button>
            )}
            <button className="btn-ghost btn-sm whitespace-nowrap" onClick={() => setSwitchOpen(true)}>
              切换资源
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-4">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-4">
          <div>
            <div className="aspect-video bg-black rounded-lg overflow-hidden">
              {currentUrl ? (
                <PlayerShell
                  url={currentUrl}
                  title={videoTitle}
                  adFilter={store.adFilter}
                  autoplayNext={store.autoplayNext}
                  episodeKey={`${sourceKey}:${vodId}:${currentIndex}`}
                  nextUrl={currentIndex + 1 < episodes.length ? episodes[currentIndex + 1] : undefined}
                  nextEpisodeKey={currentIndex + 1 < episodes.length ? `${sourceKey}:${vodId}:${currentIndex + 1}` : undefined}
                  introSkipSec={skipPref.introSec}
                  outroSkipSec={skipPref.outroSec}
                  getRestorePosition={getRestorePosition}
                  onTimeUpdate={handleProgress}
                  onPause={handleProgress}
                  positionControlsRef={positionControlsRef}
                  bookmarkStart={bookmarkStart}
                  switchStart={switchStart}
                  localSubtitle={localSubtitle?.episode === subtitleEpisode ? localSubtitle.vtt : undefined}
                  onEnded={handleEnded}
                  onQuality={(height) => {
                    // 播放实测是最权威的画质来源，回写后搜索列表里该「源 + 影片」直接显示
                    if (!sourceKey || !vodId) return;
                    useAppStore.getState().setQuality({
                      [qualityKey(sourceKey, vodId)]: { height, from: 'play', timestamp: Date.now() },
                    });
                  }}
                  onRequestSwitchSource={(reason) => {
                    toast(reason || '当前线路播放异常，已为你打开换源列表', 'warning');
                    setSwitchOpen(true);
                  }}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  {detailQuery.isLoading ? (
                    <Spinner size="lg" />
                  ) : (
                    <p className="text-faint text-sm">
                      {detailQuery.isError ? '视频加载失败，请尝试其他资源' : '无可用播放地址'}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* 手机端操作：下载本集 / 收藏 / 下载管理 / 切换资源，避免挤在顶栏。
                下载管理必须常驻一个显式入口：手机没有顶栏图标，底栏在播放页又整条隐藏，
                抽屉关掉后此前没有任何地方能再打开它看进度 */}
            {currentUrl && (
              <LocalSubtitleControls key={subtitleEpisode} onChange={(vtt) =>
                setLocalSubtitle(vtt ? { episode: subtitleEpisode, vtt } : undefined)} />
            )}
            <div className="watch-mobile-actions sm:hidden grid grid-cols-2 gap-2 mt-3">
              {verified && (
                <button className="btn-ghost btn-sm justify-center whitespace-nowrap" style={{ minHeight: 36 }} onClick={handleDownloadClick}>
                  下载本集
                </button>
              )}
              {verified && (
                <button
                  className="btn-ghost btn-sm justify-center whitespace-nowrap"
                  style={{ minHeight: 36 }}
                  aria-pressed={favorited}
                  onClick={handleFavoriteClick}
                >
                  {favorited ? '已收藏' : '收藏'}
                </button>
              )}
              {verified && (
                <button
                  className="btn-ghost btn-sm justify-center whitespace-nowrap"
                  style={{ minHeight: 36 }}
                  onClick={() => requestShowDownloadManager()}
                >
                  下载管理
                </button>
              )}
              <button className="btn-ghost btn-sm justify-center whitespace-nowrap" style={{ minHeight: 36 }} onClick={() => setSwitchOpen(true)}>
                切换资源
              </button>
            </div>

            {/* 操作栏 */}
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <button
                className="btn-ghost btn-sm"
                disabled={currentIndex <= 0}
                onClick={() => goEpisode(currentIndex - 1)}
              >
                上一集
              </button>
              <button
                className="btn-ghost btn-sm"
                disabled={episodes.length === 0 || currentIndex >= episodes.length - 1}
                onClick={() => goEpisode(currentIndex + 1)}
              >
                下一集
              </button>
              {seriesSkipKey && (
                <button
                  type="button"
                  className={cn(
                    'btn-ghost btn-sm whitespace-nowrap',
                    (skipPref.introSec > 0 || skipPref.outroSec > 0) && '!border-accent/50 !text-accent !bg-accent/10'
                  )}
                  onClick={() => {
                    setSkipPanelOpen((v) => !v);
                    setSleepPanelOpen(false);
                  }}
                  title="为当前剧集设置自动跳过片头和片尾"
                >
                  {skipPref.introSec > 0 || skipPref.outroSec > 0
                    ? `跳片头 ${formatTime(skipPref.introSec)} · 片尾 ${formatTime(skipPref.outroSec)}`
                    : '跳过片头片尾'}
                </button>
              )}
              <button
                type="button"
                className={cn(
                  'btn-ghost btn-sm whitespace-nowrap tabular-nums',
                  sleepTimer.mode !== 'off' && '!border-accent/50 !text-accent !bg-accent/10'
                )}
                onClick={() => {
                  setSleepPanelOpen((v) => !v);
                  setSkipPanelOpen(false);
                }}
                title="设置睡前定时自动暂停播放"
              >
                {sleepTimer.mode !== 'off' ? `🌙 ${formatSleepBadge(sleepTimer, sleepNow)}` : '🌙 定时关闭'}
              </button>
              <button
                type="button"
                className="btn-ghost btn-sm whitespace-nowrap"
                onClick={() => dispatchPlayerAction({ type: 'screenshot' })}
                title="截取当前高清视频画面（快捷键 S）"
              >
                📸 截图
              </button>
              <button
                type="button"
                className="btn-ghost btn-sm whitespace-nowrap"
                onClick={() => dispatchPlayerAction({ type: 'pip' })}
                title="悬浮画中画播放（快捷键 P）"
              >
                📺 画中画
              </button>
              <button
                type="button"
                className="btn-ghost btn-sm whitespace-nowrap hidden sm:inline-flex"
                onClick={() => dispatchPlayerAction({ type: 'toggle-help' })}
                title="查看全部快捷键（快捷键 ?）"
              >
                ⌨ 快捷键
              </button>
              <label className="flex items-center gap-1.5 text-xs text-muted ml-auto cursor-pointer">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-[#2563eb]"
                  checked={store.autoplayNext}
                  onChange={(e) => store.updateSettings({ autoplayNext: e.target.checked })}
                />
                自动连播
              </label>
            </div>

            {bookmarkKey && bookmarkOwner && (
              <WatchBookmarks
                key={bookmarkKey}
                bookmarkKey={bookmarkKey}
                ownerId={bookmarkOwner}
                target={{ sourceKey, vodId, index: currentIndex }}
                title={videoTitle}
                positionControlsRef={positionControlsRef}
              />
            )}

            {sleepPanelOpen && (
              <div className="mt-2.5 rounded-lg border border-line bg-surface-raised p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-content">🌙 睡眠定时关闭</span>
                  <span className="text-[11px] text-faint">到点自动暂停，适合睡前追剧看番</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {SLEEP_PRESET_MINUTES.map((min) => (
                    <button
                      key={min}
                      type="button"
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-[11px] transition-colors',
                        sleepTimer.mode === 'countdown' && sleepTimer.minutes === min
                          ? 'border-accent bg-accent/15 text-accent font-medium'
                          : 'border-line bg-card text-muted hover:text-content hover:border-accent/40'
                      )}
                      onClick={() => {
                        setSleepTimer(createCountdownTimer(min));
                        setSleepPanelOpen(false);
                        toast(`已设睡眠定时：${min} 分钟后自动暂停`, 'success');
                      }}
                    >
                      {min} 分钟
                    </button>
                  ))}
                  <button
                    type="button"
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-[11px] transition-colors',
                      sleepTimer.mode === 'end_of_episode'
                        ? 'border-accent bg-accent/15 text-accent font-medium'
                        : 'border-line bg-card text-muted hover:text-content hover:border-accent/40'
                    )}
                    onClick={() => {
                      setSleepTimer(createEndOfEpisodeTimer());
                      setSleepPanelOpen(false);
                      toast('已设睡眠定时：播完本集后自动停止', 'success');
                    }}
                  >
                    播完本集停
                  </button>
                  {sleepTimer.mode !== 'off' && (
                    <button
                      type="button"
                      className="rounded-md border border-line bg-card px-2.5 py-1 text-[11px] text-danger hover:bg-danger/10"
                      onClick={() => {
                        setSleepTimer(SLEEP_TIMER_OFF);
                        setSleepPanelOpen(false);
                        toast('已关闭睡眠定时', 'info');
                      }}
                    >
                      取消定时
                    </button>
                  )}
                </div>
              </div>
            )}

            {skipPanelOpen && seriesSkipKey && (
              <div className="mt-2.5 rounded-lg border border-line bg-surface-raised p-3 text-xs space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-content">本剧片头 / 片尾自动跳过</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className="rounded-md border border-line bg-card px-2 py-0.5 text-[11px] text-muted hover:text-accent hover:border-accent/40"
                      onClick={() => updateSkip(90, 85)}
                    >
                      动漫常用 90s/85s
                    </button>
                    <button
                      type="button"
                      className="rounded-md border border-line bg-card px-2 py-0.5 text-[11px] text-muted hover:text-accent hover:border-accent/40"
                      onClick={() => updateSkip(120, 90)}
                    >
                      剧集常用 120s/90s
                    </button>
                    <button
                      type="button"
                      className="rounded-md border border-line bg-card px-2 py-0.5 text-[11px] text-muted hover:text-danger"
                      onClick={() => updateSkip(0, 0)}
                    >
                      关闭
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="flex items-center justify-between gap-2 rounded-md border border-line/70 bg-card px-2.5 py-2">
                    <div>
                      <div className="text-content font-medium">跳过片头：{formatTime(skipPref.introSec)}</div>
                      <div className="text-[10px] text-faint">每集起播自动跳过</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        className="rounded border border-line px-1.5 py-0.5 text-[11px] text-muted hover:text-content"
                        onClick={() => updateSkip(Math.max(0, skipPref.introSec - 10), skipPref.outroSec)}
                      >
                        -10s
                      </button>
                      <button
                        type="button"
                        className="rounded border border-line px-1.5 py-0.5 text-[11px] text-muted hover:text-content"
                        onClick={() => updateSkip(skipPref.introSec + 10, skipPref.outroSec)}
                      >
                        +10s
                      </button>
                      {watchProgress.position > 5 && (
                        <button
                          type="button"
                          className="rounded bg-accent/15 px-2 py-0.5 text-[11px] text-accent font-medium hover:bg-accent/25"
                          onClick={() => updateSkip(Math.round(watchProgress.position), skipPref.outroSec)}
                        >
                          设当前点
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-md border border-line/70 bg-card px-2.5 py-2">
                    <div>
                      <div className="text-content font-medium">跳过片尾：{formatTime(skipPref.outroSec)}</div>
                      <div className="text-[10px] text-faint">剩此时长自动切下一集</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        className="rounded border border-line px-1.5 py-0.5 text-[11px] text-muted hover:text-content"
                        onClick={() => updateSkip(skipPref.introSec, Math.max(0, skipPref.outroSec - 10))}
                      >
                        -10s
                      </button>
                      <button
                        type="button"
                        className="rounded border border-line px-1.5 py-0.5 text-[11px] text-muted hover:text-content"
                        onClick={() => updateSkip(skipPref.introSec, skipPref.outroSec + 10)}
                      >
                        +10s
                      </button>
                      {watchProgress.duration > 60 && watchProgress.duration - watchProgress.position > 5 && watchProgress.duration - watchProgress.position <= 600 && (
                        <button
                          type="button"
                          className="rounded bg-accent/15 px-2 py-0.5 text-[11px] text-accent font-medium hover:bg-accent/25"
                          onClick={() => updateSkip(skipPref.introSec, Math.round(watchProgress.duration - watchProgress.position))}
                        >
                          设当前点
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 已观看百分比进度条：超过 30%/50% 自动记入类型偏好并更新首页推荐 */}
            {watchProgress.duration > 0 && (
              <div className="mt-3 rounded-lg border border-line bg-surface-raised px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-content font-medium">
                    已观看 <span className="text-accent tabular-nums">{watchProgress.percent}%</span>
                    <span className="ml-2 text-faint font-normal">
                      {formatTime(watchProgress.position)} / {formatTime(watchProgress.duration)}
                    </span>
                  </span>
                  <span className="text-[11px] text-faint">
                    {watchProgress.percent >= RECOMMEND_MIN_PERCENT
                      ? `已记录「${CATEGORY_TARGETS[detectedCategory].label}」偏好，首页将优先推荐同类影片`
                      : `观看满 ${RECOMMEND_MIN_PERCENT}% 将自动为你推荐同类「${CATEGORY_TARGETS[detectedCategory].label}」影片`}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="当前影片已观看进度"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={watchProgress.percent}
                  className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-chip"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-300"
                    style={{ width: `${watchProgress.percent}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* 剧集侧栏 */}
          <aside className="bg-surface-raised rounded-lg p-3 h-fit">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              {/* 栏目标题直接显示片名：单集电影写「剧集列表（1）」没有任何信息量。
                  当前集数在页面顶部已经有「第 x/y 集」，这里不必再重复计数 */}
              <h2 className="text-sm font-semibold text-content truncate" title={videoTitle}>
                {videoTitle}
              </h2>
              {/* 排列开关紧贴它所作用的列表：放在这里才看得出它管的是这一栏的顺序 */}
              {episodes.length > 1 && (
                <button
                  className="btn-ghost btn-sm shrink-0"
                  onClick={() => setReversed((v) => !v)}
                  aria-label={reversed ? '切换为正序排列' : '切换为倒序排列'}
                  title="调整剧集列表的排列顺序"
                >
                  <Icon
                    name="arrowDown"
                    className={cn('w-3.5 h-3.5 transition-transform', reversed && 'rotate-180')}
                  />
                  {reversed ? '正序排列' : '倒序排列'}
                </button>
              )}
            </div>
            {batchIdentity && (
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                {selectingEpisodes ? (
                  <>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() => setBatchSelection(orderedEpisodes.filter((index) => Boolean(episodes[index])))}
                    >
                      全选
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() => {
                        setBatchScope(null);
                        setBatchSelection([]);
                      }}
                    >
                      取消选择
                    </button>
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={selectedIndices.size === 0}
                      onClick={() => setBatchOptionsOpen(true)}
                    >
                      下载所选（{selectedIndices.size}）
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn-ghost btn-sm" onClick={() => setBatchScope(batchIdentity)}>
                    <Icon name="download" className="h-3.5 w-3.5" />
                    批量下载
                  </button>
                )}
              </div>
            )}
            {episodes.length === 0 ? (
              detailQuery.isLoading ? (
                <LoadingState />
              ) : (
                <EmptyState variant="plain" title={detailQuery.isError ? '获取剧集失败' : '暂无剧集信息'} />
              )
            ) : (
              <div className="grid grid-cols-5 lg:grid-cols-4 gap-1.5 max-h-[65vh] overflow-y-auto scrollbar-thin pr-1">
                {orderedEpisodes.map((realIndex) => (
                  <EpisodeButton
                    key={realIndex}
                    index={realIndex}
                    label={detailQuery.data?.episodeLabels?.[realIndex]}
                    active={!selectingEpisodes && realIndex === currentIndex}
                    selected={selectingEpisodes ? selectedIndices.has(realIndex) : undefined}
                    disabled={selectingEpisodes && !episodes[realIndex]}
                    onClick={() => {
                      if (!selectingEpisodes) goEpisode(realIndex);
                      else setBatchSelection((previous) => previous.includes(realIndex)
                        ? previous.filter((index) => index !== realIndex)
                        : [...previous, realIndex]);
                    }}
                  />
                ))}
              </div>
            )}
            <p className="hidden md:block text-[10px] text-faint mt-3 leading-relaxed">
              快捷键：空格 播放/暂停 · ←/→ 快退/快进 5s · ↑/↓ 音量 · F 全屏 · Alt+←/→ 切换集数
            </p>
          </aside>
        </div>

        {/* 猜你喜欢：按当前类型推同类型的片；点卡片去搜该片名（与首页推荐同一套行为） */}
        {store.doubanEnabled && (similar.data?.items.length ?? 0) > 0 && (
          <section aria-label="猜你喜欢" className="mt-8">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <h2 className="section-heading rounded-lg bg-surface/85 px-2.5 py-1 text-content backdrop-blur-sm">猜你喜欢</h2>
              <span className="chip bg-surface/85 text-muted max-w-[70%] truncate backdrop-blur-sm">
                因为你在看「{videoTitle}」· {likes.tag}
              </span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
              {similar.data!.items.slice(0, 12).map((item) => (
                <DoubanCard
                  key={item.id}
                  item={item}
                  onClick={() => router.push(`/?s=${encodeURIComponent(item.title)}`)}
                />
              ))}
            </div>
          </section>
        )}
      </main>

      {switchOpen && (
        <SwitchSourceModal
          key={JSON.stringify([sourceKey, vodId, currentIndex])}
          currentTitle={videoTitle}
          currentYear={detailQuery.data?.videoInfo?.year}
          currentSourceKey={sourceKey}
          currentVodId={vodId}
          currentIndex={currentIndex}
          currentEpisodeLabel={detailQuery.data?.episodeLabels?.[currentIndex]}
          getPosition={() => positionControlsRef.current?.getPosition() ?? watchProgress.position}
          onClose={() => setSwitchOpen(false)}
        />
      )}
    </div>
  );
}

/** 集数按钮：激活时自动滚动进可视区（长剧列表） */
function EpisodeButton({ index, label, active, selected, disabled, onClick }: {
  index: number;
  label?: string;
  active: boolean;
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <button
      ref={ref}
      type="button"
      className={cn('btn btn-sm !px-1', active || selected ? 'episode-active' : 'btn-ghost')}
      aria-label={label || (selected === undefined ? undefined : `第 ${index + 1} 集`)}
      title={label || undefined}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
    >
      {label ? <span className="truncate">{label}</span> : index + 1}
    </button>
  );
}

function BackButton() {
  const router = useRouter();
  return (
    <button
      className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm text-muted hover:text-content hover:bg-hover transition-colors"
      onClick={() => {
        if (window.history.length > 1) router.back();
        else router.push('/');
      }}
      aria-label="返回"
    >
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
      </svg>
      <span className="hidden sm:inline">返回</span>
    </button>
  );
}

/** 首页按钮：直达首页，避免从外链进入时逐级 back */
function HomeButton() {
  return (
    <Link
      href="/"
      className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm text-muted hover:text-content hover:bg-hover transition-colors"
      aria-label="回首页"
      title="回首页"
    >
      <Icon name="home" className="w-5 h-5" />
      <span className="hidden sm:inline">首页</span>
    </Link>
  );
}

/**
 * 把「当前看的这部片」归到豆瓣推荐用的一个 tag 上。
 * 依据：详情接口的 typeName / area 加上片名关键词（很多源只在片名里写类型，如「… 国语版」）；
 * 集数 > 1 视为剧集，否则视为电影 —— type 决定了可用哪些 tag（电影的 tag 集与剧集不同）。
 * 判断不出就给「热门」，保证那一栏永远有内容。
 */
function pickGenre(
  info: { typeName?: string; area?: string; desc?: string } | undefined,
  title: string,
  episodeCount: number
): { type: 'movie' | 'tv'; tag: string } {
  const type: 'movie' | 'tv' = episodeCount > 1 ? 'tv' : 'movie';
  const detected = categoryFromText(info?.typeName, title, info?.desc);
  if (detected && detected !== 'movie' && detected !== 'tv') {
    if (detected === 'anime') return { type, tag: type === 'tv' ? '日本动画' : '动画' };
    return { type: CATEGORY_TARGETS[detected].type, tag: CATEGORY_TARGETS[detected].tag };
  }
  const hay = `${info?.typeName ?? ''} ${info?.area ?? ''} ${title}`;
  const has = (...words: string[]) => words.some((w) => hay.includes(w));

  if (has('日本', '日剧')) return { type, tag: type === 'tv' ? '日剧' : '日本' };
  if (has('韩国', '韩剧')) return { type, tag: type === 'tv' ? '韩剧' : '韩国' };
  if (has('美国', '欧美', '美剧')) return { type, tag: type === 'tv' ? '美剧' : '欧美' };
  if (has('英国', '英剧')) return { type, tag: type === 'tv' ? '英剧' : '欧美' };
  if (has('香港', '港剧', '港产')) return { type, tag: type === 'tv' ? '港剧' : '华语' };
  if (has('国产', '华语', '中国', '内地', '大陆')) return { type, tag: type === 'tv' ? '国产剧' : '华语' };
  return { type, tag: '热门' };
}
