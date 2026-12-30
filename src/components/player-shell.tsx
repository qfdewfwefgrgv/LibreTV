'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import Artplayer from 'artplayer';
import Hls, { type HlsConfig } from 'hls.js';

import { PlaybackRecovery, describeHlsError } from '@/lib/playback-recovery';
import { createHlsLoader } from '@/lib/hls-loader';
import {
  getVideoPrefetcher,
  getNextEpisodePrefetcher,
} from '@/lib/video-prefetcher';
import { loadCacheSettings } from '@/lib/video-cache';
import { formatTime } from '@/lib/utils';
import { recordDiagnostic } from '@/lib/diagnostic-log';
import { prefersTouchPointer } from '@/lib/touch-pointer';
import {
  ART_DEFAULT_CONTROL_HIDE_MS,
  DESKTOP_CONTROL_HIDE_MS,
  TOUCH_CONTROL_HIDE_MS,
} from '@/lib/control-hide';
import {
  readSavedPlaybackRate,
  resolveStartPositionWithIntroSkip,
  savePlaybackRate,
  shouldTriggerOutroSkip,
} from '@/lib/watch-skip';
import {
  PLAYER_ACTION_EVENT,
  stepPlaybackRate,
  type PlayerActionEventDetail,
} from '@/lib/sleep-timer';

/**
 * 播放器外壳：ArtPlayer + hls.js（旧版 player.js 的 React 化）。
 * 保留：广告分片过滤、自动连播回调、进度回调、快捷键、移动端长按倍速、错误恢复。
 * 移除：DOM 手工操作、watch.html 跳转链、localStorage 状态总线。
 *
 * 关键设计：ArtPlayer 实例只在挂载时创建一次，换集（url 变化）只「切换 HLS 源」
 * 而不销毁重建。否则在「网页全屏（页面全屏）」下整实例重建会丢失全屏上下文、
 * 重建 <video> 元素，触发「黑屏有声」的渲染竞态。
 */

export interface PlayerPositionControls {
  getPosition: () => number | null;
  seek: (seconds: number) => boolean;
}

interface PlayerShellProps {
  url: string;
  title: string;
  adFilter: boolean;
  autoplayNext: boolean;
  /** 剧集标识 `${source}:${vodId}:${episodeIndex}`（片段缓存按集淘汰的分组键） */
  episodeKey?: string;
  /** 下一集 m3u8 地址：当前集预取完成后预热下一集前 7 分钟 */
  nextUrl?: string;
  nextEpisodeKey?: string;
  /** 片头自动跳过秒数（0 表示关闭） */
  introSkipSec?: number;
  /** 片尾提前切下一集秒数（0 表示关闭） */
  outroSkipSec?: number;
  /** 进度恢复：优先 URL position，其次查询该回调（返回 0 表示无记录） */
  getRestorePosition?: () => number | Promise<number>;
  onTimeUpdate?: (position: number, duration: number) => void;
  onEnded?: () => void;
  onPause?: (position: number, duration: number) => void;
  positionControlsRef?: RefObject<PlayerPositionControls | null>;
  bookmarkStart?: number;
  switchStart?: number;
  localSubtitle?: string;
  /**
   * 实测画质（视频高度，像素）。
   * 单码率 m3u8 / 直链的分辨率只能等解码后才知道，播放一次后回写缓存，
   * 下次搜索同一部剧就能直接显示画质，不必再探测。
   */
  onQuality?: (height: number) => void;
  /** 恢复策略判源不可用（重试耗尽/格式硬失败）时回调：父级弹出换源面板 */
  onRequestSwitchSource?: (reason: string) => void;
}

export function PlayerShell({
  url,
  title,
  adFilter,
  autoplayNext,
  episodeKey,
  nextUrl,
  nextEpisodeKey,
  introSkipSec = 0,
  outroSkipSec = 0,
  getRestorePosition,
  onTimeUpdate,
  onEnded,
  onPause,
  positionControlsRef,
  bookmarkStart,
  switchStart,
  localSubtitle,
  onQuality,
  onRequestSwitchSource,
}: PlayerShellProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const artRef = useRef<any>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [error, setError] = useState('');
  const [hint, setHint] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const [stalled, setStalled] = useState(false);
  const stallTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // 起播前的品牌占位图（沿用旧版 nomedia 素材），实际开始播放后隐藏
  const [showPoster, setShowPoster] = useState(true);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryRef = useRef<() => void>(() => {});
  const tempFastForwardRef = useRef(false);

  // 始终持有最新 props/回调，避免重建播放器
  const propsRef = useRef({
    url, title, adFilter, autoplayNext, episodeKey, nextUrl, nextEpisodeKey,
    introSkipSec, outroSkipSec, bookmarkStart, switchStart,
    getRestorePosition, onTimeUpdate, onEnded, onPause, onQuality, onRequestSwitchSource,
  });
  propsRef.current = {
    url, title, adFilter, autoplayNext, episodeKey, nextUrl, nextEpisodeKey,
    introSkipSec, outroSkipSec, bookmarkStart, switchStart,
    getRestorePosition, onTimeUpdate, onEnded, onPause, onQuality, onRequestSwitchSource,
  };
  const activeEpisodeRef = useRef({ url, episodeKey, onPause });
  if (activeEpisodeRef.current.url === url && activeEpisodeRef.current.episodeKey === episodeKey) {
    activeEpisodeRef.current.onPause = onPause;
  }
  const lastSaveRef = useRef(0);

  /** 上报实测画质：多次上报取大值由调用方决定，这里只管把拿到的高度传出去 */
  const reportQuality = (height: number) => {
    if (height > 0) propsRef.current.onQuality?.(height);
  };

  // 跨集共享、每次换集重置的播放链路状态
  // 媒体健康度：音频轨可播不代表视频轨正常（「黑屏但有声」的假死态）。
  // 仅当有分片真正进入 MSE buffer 后才视为恢复，错误遮罩才能被清除。
  const mediaHealthyRef = useRef(true);
  const playbackStartedRef = useRef(false);
  // 起播阶段的 video 元素级错误允许自愈重试一次（重建 hls/MSE）
  const videoErrorRetryUsedRef = useRef(false);
  // 进度恢复每集只执行一次（MANIFEST_PARSED 可能因代理回退再次触发）
  const restoredRef = useRef(false);
  // 某些 HLS 源在 MANIFEST_PARSED 时 duration 仍未就绪，延迟到媒体元数据可用后恢复
  const restoreCleanupRef = useRef<(() => void) | null>(null);
  // timeupdate 续跑预取的游标：必须按集清零，否则会沿用上一集的时间戳推迟首次续跑
  const lastPrefetchEnsureRef = useRef(0);
  // setupHls 可能改走代理形式，video:error 重试要用最近一次的地址
  const currentMediaUrlRef = useRef(url);
  // 本集的恢复策略实例：跨直连/代理两级重建共享计数
  const recoveryRef = useRef<PlaybackRecovery | null>(null);
  // 自然播完标记，卸载时不回写进度（避免覆盖「已看完」记录）
  const endedRef = useRef(false);
  // 片尾自动切集每集仅触发一次
  const outroSkippedRef = useRef(false);

  const showHint = (text: string) => {
    setHint(text);
    if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
    hintTimerRef.current = setTimeout(() => setHint(''), 2500);
  };

  // 片段缓存开启时调大 hls.js 自身缓冲，缓冲之外的空窗由预取器补齐
  const buildHlsConfig = (): Partial<HlsConfig> => {
    const p = propsRef.current;
    const cacheSettings = loadCacheSettings();
    const cacheEnabled = cacheSettings.enabled && !!p.episodeKey;
    return {
      debug: false,
      enableWorker: true,
      backBufferLength: 90,
      maxBufferLength: cacheEnabled ? 120 : 30,
      maxMaxBufferLength: cacheEnabled ? 600 : 60,
      maxBufferSize: (cacheEnabled ? 90 : 30) * 1000 * 1000,
      maxBufferHole: 0.5,
      fragLoadingMaxRetry: 6,
      fragLoadingRetryDelay: 1000,
      manifestLoadingMaxRetry: 3,
      manifestLoadingRetryDelay: 1000,
      startLevel: -1,
      abrEwmaDefaultEstimate: 500_000,
      appendErrorMaxRetry: 5,
      // 组合 loader：广告过滤（blockAd 随设置）+ 片段缓存命中（cacheEnabled）
      loader: createHlsLoader(Hls, { blockAd: p.adFilter }) as unknown as HlsConfig['loader'],
    };
  };

  // 当前集预取（episodeKey 缺省 = 关闭，见 ensure 内部 settings.enabled 判断）
  const ensurePrefetch = (mediaUrl: string, currentTime: number, horizonSeconds?: number) => {
    const p = propsRef.current;
    if (!hlsRef.current || !p.episodeKey) return;
    getVideoPrefetcher().ensure({
      m3u8Url: mediaUrl,
      currentTime,
      episodeKey: p.episodeKey,
      horizonSeconds,
      onProgress: (stats) => {
        // 当前集预取完成且存在下一集：用独立预取器预热下一集前 7 分钟
        if (stats.state === 'done' && p.nextUrl && isHlsUrl(p.nextUrl) && p.nextEpisodeKey) {
          getNextEpisodePrefetcher().ensure({
            m3u8Url: p.nextUrl,
            currentTime: 0,
            episodeKey: p.nextEpisodeKey,
            horizonSeconds: 420,
          });
        }
      },
    });
  };

  const seekToBookmark = (video: HTMLVideoElement, seconds: number | undefined) => {
    if (seconds === undefined || !Number.isFinite(video.duration)
      || !Number.isFinite(seconds) || seconds < 0 || seconds >= video.duration) return false;
    video.currentTime = seconds;
    const p = propsRef.current;
    if (shouldTriggerOutroSkip({
      currentTime: seconds, duration: video.duration, outroSkipSec: p.outroSkipSec,
      autoplayNext: p.autoplayNext, hasNextEpisode: Boolean(p.nextUrl),
    })) outroSkippedRef.current = true;
    return true;
  };

  const prepareRestore = (video: HTMLVideoElement, onRestored?: (position: number) => void) => {
    restoreCleanupRef.current?.();
    let cancelled = false;
    let restoreInFlight = false;
    const restoreAndStart = async () => {
      if (cancelled || restoredRef.current || restoreInFlight) return;

      if (!(video.duration > 0)) return;

      restoreInFlight = true;
      try {
        const switchStart = propsRef.current.switchStart;
        const switched = switchStart !== undefined && seekToBookmark(video, switchStart);
        if (switched) showHint(`已换源，从 ${formatTime(switchStart)} 继续播放`);
        if (!switched && !seekToBookmark(video, propsRef.current.bookmarkStart)) {
          const saved = await Promise.resolve().then(() => propsRef.current.getRestorePosition?.()).catch(() => 0);
          if (cancelled || restoredRef.current) return;
          const startDecision = resolveStartPositionWithIntroSkip({
            savedPosition: saved ?? 0,
            introSkipSec: propsRef.current.introSkipSec,
            duration: video.duration,
          });
          if (startDecision.position > 0) {
            video.currentTime = startDecision.position;
            showHint(
              startDecision.reason === 'intro_skip'
                ? `已自动跳过片头 ${formatTime(startDecision.position)}`
                : `已从 ${formatTime(startDecision.position)} 继续播放`
            );
          }
        }
        restoredRef.current = true;
        restoreCleanupRef.current?.();
        restoreCleanupRef.current = null;
        onRestored?.(video.currentTime);
        video.play().catch(() => {});
      } finally {
        restoreInFlight = false;
      }
    };

    const restoreEvents = ['loadedmetadata', 'durationchange', 'canplay'] as const;
    const onRestoreEvent = () => { void restoreAndStart(); };
    restoreEvents.forEach((event) => video.addEventListener(event, onRestoreEvent));
    restoreCleanupRef.current = () => {
      cancelled = true;
      restoreEvents.forEach((event) => video.removeEventListener(event, onRestoreEvent));
    };
    return restoreAndStart;
  };

  /**
   * 初始化 HLS，直连失败时可回退到同源代理。换集复用 ArtPlayer 实例。
   */
  const setupHls = (video: HTMLVideoElement, mediaUrl: string, allowProxyFallback: boolean) => {
    hlsRef.current?.destroy();
    currentMediaUrlRef.current = mediaUrl;
    const hls = new Hls(buildHlsConfig());
    hlsRef.current = hls;
    const restoreAndStart = prepareRestore(video, (position) => ensurePrefetch(mediaUrl, position));

    hls.loadSource(mediaUrl);
    hls.attachMedia(video);

    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      recoveryRef.current?.markHealthy();
      // master playlist 的档位高度：多码率源在这里就能拿到上限
      const heights = hls.levels
        .map((level) => level.height)
        .filter((h): h is number => typeof h === 'number' && h > 0);
      if (heights.length > 0) reportQuality(Math.max(...heights));
      // 进度恢复改由 restoreAndStart 处理：duration 未就绪时不消费标记，挂事件重试
      void restoreAndStart();
    });
    // 播放链路恢复（FRAG_LOADED / MANIFEST_PARSED）：静默窗外清零连续失败计数
    hls.on(Hls.Events.FRAG_LOADED, () => recoveryRef.current?.markHealthy());
    // 单码率源在 MANIFEST 阶段拿不到 height（清单尚未解析），这里补一次。
    // 注意 data.level 是档位下标，分辨率在 levelInfo 上
    hls.on(Hls.Events.LEVEL_LOADED, (_evt, data) => {
      const height = data.levelInfo?.height;
      if (typeof height === 'number') reportQuality(height);
    });
    // 分片真正进入 MSE buffer 才算媒体恢复：此时视频轨可渲染，错误态可解除
    hls.on(Hls.Events.FRAG_BUFFERED, () => {
      mediaHealthyRef.current = true;
    });

    hls.on(Hls.Events.ERROR, (_evt, data) => {
      if (!data.fatal) return;
      const recovery = recoveryRef.current;
      if (!recovery) return;
      const decision = recovery.onFatal(data.type, data.details);
      switch (decision.action) {
        case 'ignore':
          break;
        case 'retry': {
          // 前两次重试保留直连；达到退避阈值或清单级错误时升级为代理形式
          // （同源 cookie 鉴权，规避 CORS/防盗链/分片被拒）
          if (
            allowProxyFallback &&
            !mediaUrl.startsWith('/api/proxy') &&
            (decision.attempt >= 2 || data.details === 'manifestLoadError')
          ) {
            showHint('直连失败，改用代理重试...');
            setupHls(video, `/api/proxy?url=${encodeURIComponent(mediaUrl)}`, false);
            return;
          }
          showHint(`${decision.reason}（第 ${decision.attempt} 次）...`);
          recovery.schedule(decision.delayMs, () => hls.startLoad());
          break;
        }
        case 'recover-media': {
          showHint(`${decision.reason}（第 ${decision.attempt} 次）...`);
          if (decision.swapAudio) hls.swapAudioCodec?.();
          hls.recoverMediaError();
          break;
        }
        case 'switch-source': {
          recordDiagnostic('playback-error', {
            feature: 'playback', reason: data.type === 'networkError' ? 'network'
              : data.type === 'mediaError' ? 'decode' : 'unknown',
          });
          // 覆盖播放开始后的场景：起播失败走 setError 遮罩；
          // 播放中失败走回调弹换源面板（父级未提供回调时同样 setError）
          const message = `${describeHlsError(data.type, data.details)}：${decision.reason}`;
          if (playbackStartedRef.current) {
            showHint(message);
            propsRef.current.onRequestSwitchSource?.(decision.reason);
          } else {
            setError(`视频加载失败，${message}，请尝试其他视频源`);
          }
          break;
        }
      }
    });
  };

  /** 换集：重置每集状态并切换到新 HLS 源（不重建 ArtPlayer）。 */
  /** 是否为 HLS 播放列表；非 HLS（如本地 mp4 直链）走原生播放，不经 hls.js */
  const isHlsUrl = (u: string) => /\.m3u8(\?|#|$)/i.test(u);

  const isCurrentEpisode = () => activeEpisodeRef.current.episodeKey === propsRef.current.episodeKey
    && activeEpisodeRef.current.url === propsRef.current.url;

  const saveCurrentProgress = () => {
    const art = artRef.current;
    if (!art || !restoredRef.current || endedRef.current) return;
    activeEpisodeRef.current.onPause?.(art.currentTime, art.duration);
  };

  const resetStall = () => {
    clearTimeout(stallTimer.current);
    stallTimer.current = undefined;
    setStalled(false);
  };

  const loadEpisode = (targetUrl: string) => {
    if (!targetUrl) return;
    resetStall();
    mediaHealthyRef.current = true;
    playbackStartedRef.current = false;
    videoErrorRetryUsedRef.current = false;
    restoredRef.current = false;
    endedRef.current = false;
    outroSkippedRef.current = false;
    lastSaveRef.current = 0;
    lastPrefetchEnsureRef.current = 0;
    recoveryRef.current = new PlaybackRecovery();
    // 换集时清掉上一集的预取窗口，避免带宽被旧集占用
    getVideoPrefetcher().stop();
    setError('');
    setShowPoster(true);
    const art = artRef.current;
    if (!art) return;
    if (!isHlsUrl(propsRef.current.url)) {
      // 直链（本地 mp4/mkv 等）：交给 <video> 原生播放，hls.js 解析不了这类地址
      hlsRef.current?.destroy();
      hlsRef.current = null;
      currentMediaUrlRef.current = targetUrl;
      prepareRestore(art.video);
      art.video.src = targetUrl;
      return;
    }
    setupHls(art.video, targetUrl, true);
  };

  // —— 创建播放器（仅一次，挂载即创建） ——
  useEffect(() => {
    if (!containerRef.current || !propsRef.current.url) return;
    const initialUrl = propsRef.current.url;
    // ArtPlayer 默认 3 秒才隐藏控制栏；桌面失去鼠标悬停后缩短为 0.8 秒。
    // 触屏没有 hover，自动隐藏会让按钮来不及点（issue #937）：改为常驻，
    // 由「点按视频 toggle」收起。CONTROL_HIDE_TIME 是 static，创建后修改立即生效。
    const touchPointer = prefersTouchPointer();
    Artplayer.CONTROL_HIDE_TIME = touchPointer ? TOUCH_CONTROL_HIDE_MS : DESKTOP_CONTROL_HIDE_MS;

    // 初始化每集状态
    mediaHealthyRef.current = true;
    playbackStartedRef.current = false;
    videoErrorRetryUsedRef.current = false;
    restoredRef.current = false;
    recoveryRef.current = new PlaybackRecovery();
    endedRef.current = false;
    outroSkippedRef.current = false;

    const art = new Artplayer({
      container: containerRef.current,
      url: initialUrl,
      // 本地 mp4 等直链用原生播放；只有 m3u8 才交给 hls.js
      type: isHlsUrl(initialUrl) ? 'm3u8' : 'mp4',
      volume: 0.8,
      autoplay: true,
      pip: true,
      autoMini: false,
      screenshot: true,
      setting: true,
      playbackRate: true,
      aspectRatio: true,
      fullscreen: true,
      fullscreenWeb: true,
      miniProgressBar: true,
      mutex: true,
      backdrop: true,
      playsInline: true,
      airplay: true,
      hotkey: false,
      theme: '#2563eb',
      lang: navigator.language.toLowerCase().startsWith('zh') ? 'zh-cn' : 'en',
      moreVideoAttr: { crossOrigin: 'anonymous', playsInline: true },
      customType: {
        m3u8: (video: HTMLVideoElement, mediaUrl: string) => {
          setupHls(video, mediaUrl, true);
        },
      },
    });
    artRef.current = art;
    if (!isHlsUrl(initialUrl)) void prepareRestore(art.video)();

    const videoIsReady = () => art.video.readyState >= 2
      && Number.isFinite(art.video.duration) && art.video.duration > 0;
    if (positionControlsRef) {
      positionControlsRef.current = {
        getPosition: () => isCurrentEpisode() && restoredRef.current &&
          art.video.readyState >= 1 && Number.isFinite(art.video.currentTime) ? art.video.currentTime : null,
        seek: (seconds) => {
          if (!videoIsReady() || !seekToBookmark(art.video, seconds)) return false;
          restoredRef.current = true;
          restoreCleanupRef.current?.();
          restoreCleanupRef.current = null;
          return true;
        },
      };
    }

    /**
     * 读解码后的真实分辨率。
     * 单码率 m3u8 / mp4 直链的清单里没有画质字段，服务端无论如何探测不到，
     * 只有 video 元素的 videoHeight 是真的——这是「播放一次即记住画质」链路的唯一数据源。
     * loadedmetadata 在部分浏览器上 videoHeight 仍为 0，因此 resize / canplay / playing
     * 各补一次机会，不能只赌单一事件时机。
     */
    const reportVideoHeight = () => {
      const height = art.video?.videoHeight;
      if (typeof height === 'number' && height > 0) reportQuality(height);
    };
    art.on('video:loadedmetadata', reportVideoHeight);
    art.on('video:canplay', reportVideoHeight);
    // resize 不在 ArtPlayer 的视频事件转发表里，直接挂原生事件
    art.video?.addEventListener('resize', reportVideoHeight);

    art.on('video:loadedmetadata', () => {
      // ArtPlayer 运行时支持 title 选项（类型定义未覆盖），用于界面标题展示
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (art as any).title = propsRef.current.title;
      } catch { /* 忽略 */ }
      // 恢复用户偏好的播放倍速（仅非 1x 时提示）
      const preferredRate = readSavedPlaybackRate();
      if (preferredRate !== 1 && art.video) {
        art.playbackRate = preferredRate;
      }
    });

    art.on('video:ratechange', () => {
      const rate = art.video?.playbackRate;
      // 移动端长按 3x / 桌面端长按右箭头临时倍速不写入持久化偏好
      if (!tempFastForwardRef.current && typeof rate === 'number' && rate >= 0.5 && rate <= 2.5) {
        savePlaybackRate(rate);
      }
    });

    art.on('video:playing', () => {
      playbackStartedRef.current = true;
      setShowPoster(false);
      // 仅在媒体真正恢复（有分片进入 buffer）后清错误遮罩：
      // 否则「视频轨挂了、音频轨先播出来」时会清掉遮罩，留下黑屏假死态
      if (mediaHealthyRef.current) setError('');
      reportVideoHeight();
    });
    art.on('video:error', () => {
      mediaHealthyRef.current = false;
      // 起播阶段的 video 元素级错误（MSE/解码偶发失败）：重建一次播放链路自愈，
      // 而不是直接钉死错误遮罩——重建后视频轨重新 append，黑屏有声即可解除
      if (isHlsUrl(propsRef.current.url) && !playbackStartedRef.current && !videoErrorRetryUsedRef.current) {
        videoErrorRetryUsedRef.current = true;
        showHint('播放异常，正在重试...');
        setupHls(art.video, currentMediaUrlRef.current, true);
        return;
      }
      const code = art.video.error?.code;
      recordDiagnostic('playback-error', {
        feature: 'playback', reason: code === 2 ? 'network' : code === 3 ? 'decode' : code === 4 ? 'unsupported' : 'unknown',
      });
      setError('视频播放失败，请尝试其他视频源');
    });
    art.on('video:timeupdate', () => {
      if (!restoredRef.current || endedRef.current || !isCurrentEpisode()) return;
      const now = Date.now();
      if (now - lastSaveRef.current > 5000) {
        lastSaveRef.current = now;
        propsRef.current.onTimeUpdate?.(art.currentTime, art.duration);
      }
      // 片尾自动跳过并切下一集
      if (
        !outroSkippedRef.current &&
        shouldTriggerOutroSkip({
          currentTime: art.currentTime,
          duration: art.duration,
          outroSkipSec: propsRef.current.outroSkipSec ?? 0,
          autoplayNext: propsRef.current.autoplayNext,
          hasNextEpisode: Boolean(propsRef.current.nextUrl),
        })
      ) {
        outroSkippedRef.current = true;
        endedRef.current = true;
        showHint('已跳过片尾，自动切换下一集…');
        propsRef.current.onEnded?.();
        return;
      }
      // 每 30s 续跑一次前向预取窗口（ensure 幂等，窗口未覆盖足够余量才会重建）
      if (now - lastPrefetchEnsureRef.current > 30_000) {
        lastPrefetchEnsureRef.current = now;
        // 用 currentMediaUrlRef（代理回退后的实际地址）：否则预取的 key 与
        // loader 读取的 key 不一致，缓存永不命中且直连 fetch 白耗流量
        ensurePrefetch(currentMediaUrlRef.current, art.currentTime);
      }
    });
    art.on('video:seeked', () => {
      ensurePrefetch(currentMediaUrlRef.current, art.currentTime);
    });
    art.on('video:pause', () => {
      resetStall();
      saveCurrentProgress();
      // 暂停 = 预取黄金窗口：解除限速并无限铺满整集（用户主动行为，带宽占用可接受）
      // waiting 触发的限速在此解除，否则黄金窗口会被 500ms 轮询冻结
      getVideoPrefetcher().setThrottled(false);
      ensurePrefetch(currentMediaUrlRef.current, art.currentTime, 0);
    });
    art.on('video:waiting', () => {
      // 卡顿：预取临时让出带宽给播放
      getVideoPrefetcher().setThrottled(true);
      if (stallTimer.current || !playbackStartedRef.current || art.video.paused || art.video.seeking) return;
      const position = art.video.currentTime;
      stallTimer.current = setTimeout(() => {
        stallTimer.current = undefined;
        if (isCurrentEpisode() && !art.video.paused && !art.video.seeking && art.video.readyState < 3 &&
            art.video.currentTime - position < 0.25) {
          recordDiagnostic('playback-stall', { feature: 'playback' });
          setStalled(true);
        }
      }, 8_000);
    });
    art.on('video:playing', () => {
      resetStall();
      getVideoPrefetcher().setThrottled(false);
    });
    art.on('video:ended', () => {
      resetStall();
      if (endedRef.current || !isCurrentEpisode()) return;
      endedRef.current = true;
      propsRef.current.onEnded?.();
    });

    retryRef.current = () => {
      setError('');
      loadEpisode(currentMediaUrlRef.current || propsRef.current.url);
    };

    const captureFrame = () => {
      const video = art.video;
      if (!video || !video.videoWidth || !video.videoHeight) {
        showHint('视频画面尚未就绪，稍后再试');
        return;
      }
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no-ctx');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/png');
        const safeName = (propsRef.current.title || 'libretv').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
        const stamp = formatTime(video.currentTime || 0).replace(/:/g, '-');
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `${safeName}_${stamp}.png`;
        a.click();
        showHint(`已保存截图 (${canvas.width}×${canvas.height})`);
      } catch {
        showHint('当前源受跨域保护，暂不支持直接截图');
      }
    };

    const togglePictureInPicture = async () => {
      const video = art.video;
      if (!video) return;
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
          showHint('已退出画中画');
        } else if (typeof video.requestPictureInPicture === 'function' && document.pictureInPictureEnabled) {
          await video.requestPictureInPicture();
          showHint('画中画已开启');
        } else {
          showHint('当前浏览器不支持画中画');
        }
      } catch {
        showHint('无法开启画中画，请先开始播放');
      }
    };

    const onPlayerAction = (ev: Event) => {
      const detail = (ev as CustomEvent<PlayerActionEventDetail>).detail;
      if (!detail) return;
      if (detail.type === 'screenshot') captureFrame();
      else if (detail.type === 'pip') void togglePictureInPicture();
      else if (detail.type === 'toggle-help') setShowHelp((v) => !v);
      else if (detail.type === 'pause') {
        art.pause();
        if (detail.reason) showHint(detail.reason);
      }
    };
    window.addEventListener(PLAYER_ACTION_EVENT, onPlayerAction);

    // —— 键盘快捷键（支持影院级操作 + 桌面端长按 → 临时 2.5 倍速快进） ——
    let rightHoldTimer: ReturnType<typeof setTimeout> | null = null;
    let rightHoldActive = false;
    let rightHoldOriginRate = 1.0;

    const shortcuts = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // 输入框或按钮获得焦点时不劫持按键：否则空格会吞掉按钮的默认激活
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable || target.closest('button')) return;
      const current = artRef.current;
      if (!current) return;
      if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); return; } // 由父层处理集数切换
      if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); return; }
      if (e.ctrlKey || e.metaKey) return;
      switch (e.key) {
        case 'ArrowLeft':
          if (current.currentTime > 5) { current.currentTime -= 5; showHint('快退 5s'); e.preventDefault(); }
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (e.repeat) break;
          if (!rightHoldTimer && !rightHoldActive) {
            rightHoldOriginRate = current.video?.playbackRate || 1.0;
            rightHoldTimer = setTimeout(() => {
              rightHoldTimer = null;
              if (current.video && !current.video.paused) {
                rightHoldActive = true;
                tempFastForwardRef.current = true;
                current.video.playbackRate = 2.5;
                showHint('▶▶ 2.5 倍速快进中');
              }
            }, 350);
          }
          break;
        case 'ArrowUp':
          if (current.volume < 1) { current.volume = Math.min(1, current.volume + 0.1); showHint(`音量 ${Math.round(current.volume * 100)}%`); e.preventDefault(); }
          break;
        case 'ArrowDown':
          if (current.volume > 0) { current.volume = Math.max(0, current.volume - 0.1); showHint(`音量 ${Math.round(current.volume * 100)}%`); e.preventDefault(); }
          break;
        case ' ':
          current.toggle(); showHint(current.playing ? '继续播放' : '已暂停'); e.preventDefault();
          break;
        case 'f': case 'F':
          current.fullscreen = !current.fullscreen; e.preventDefault();
          break;
        case 'm': case 'M':
          current.muted = !current.muted;
          showHint(current.muted ? '已静音' : '已取消静音');
          e.preventDefault();
          break;
        case 'p': case 'P':
          void togglePictureInPicture();
          e.preventDefault();
          break;
        case 's': case 'S':
          captureFrame();
          e.preventDefault();
          break;
        case '[': {
          const next = stepPlaybackRate(current.video?.playbackRate || 1, -1);
          current.playbackRate = next;
          showHint(`倍速 ${next}x`);
          e.preventDefault();
          break;
        }
        case ']': {
          const next = stepPlaybackRate(current.video?.playbackRate || 1, 1);
          current.playbackRate = next;
          showHint(`倍速 ${next}x`);
          e.preventDefault();
          break;
        }
        case '?':
          setShowHelp((v) => !v);
          e.preventDefault();
          break;
        case 'Escape':
          setShowHelp(false);
          break;
      }
    };
    const shortcutsUp = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowRight') return;
      const current = artRef.current;
      if (rightHoldTimer) {
        clearTimeout(rightHoldTimer);
        rightHoldTimer = null;
        // 短按右箭头：快进 5 秒
        if (current && current.duration - current.currentTime > 5) {
          current.currentTime += 5;
          showHint('快进 5s');
        }
      } else if (rightHoldActive) {
        rightHoldActive = false;
        if (current?.video) {
          current.video.playbackRate = rightHoldOriginRate;
          showHint(`恢复 ${rightHoldOriginRate}x`);
        }
        tempFastForwardRef.current = false;
      }
    };
    document.addEventListener('keydown', shortcuts);
    document.addEventListener('keyup', shortcutsUp);

    // —— 移动端长按 3 倍速 ——
    let longPressTimer: ReturnType<typeof setTimeout> | null = null;
    let isLongPress = false;
    let originalRate = 1.0;
    const el = containerRef.current;

    // 全屏时播放器覆盖整个视口，无法依赖 mouseleave 判断“移出播放器”。
    // 改为按鼠标活动计时：停止移动后快速收起控制栏，移动时立即显示。
    let controlHideTimer: ReturnType<typeof setTimeout> | null = null;
    const showControlsOnPointerMove = () => {
      art.controls.show = true;
      if (controlHideTimer) clearTimeout(controlHideTimer);
      controlHideTimer = setTimeout(() => {
        if (!art.setting.show) art.controls.show = false;
      }, 800);
    };
    const hideControlsOnMouseLeave = () => {
      if (controlHideTimer) clearTimeout(controlHideTimer);
      controlHideTimer = null;
      art.controls.show = false;
    };
    // 触屏不监听 mousemove/mouseleave，也跳过初始显示：iOS 点按视频的合成事件
    // 序列是 mousemove → click，若 mousemove 先把 show 置 true，紧跟的 ArtPlayer
    // click toggle 会把它翻回 false——控制栏「闪一下即隐」，正是 issue #937 的病灶
    if (!touchPointer) {
      el?.addEventListener('mousemove', showControlsOnPointerMove);
      el?.addEventListener('mouseleave', hideControlsOnMouseLeave);
      showControlsOnPointerMove();
    }

    const onTouchStart = (e: TouchEvent) => {
      if (art.video?.paused) return;
      // 已有触控在处理时忽略新手指：否则第二指会把 originalRate 捕获成 3.0，
      // 松手后倍速永久卡在 3x；旧定时器句柄也会被覆盖成无法清除的幽灵触发
      if (isLongPress || longPressTimer) return;
      // 控制栏 / 设置面板上的长按不触发倍速（按住进度条拖动、长按倍速菜单项会误触）
      if ((e.target as HTMLElement).closest?.('.art-controls, .art-settings')) return;
      originalRate = art.video.playbackRate;
      longPressTimer = setTimeout(() => {
        if (art.video?.paused) return;
        tempFastForwardRef.current = true;
        art.video.playbackRate = 3.0;
        isLongPress = true;
        showHint('3 倍速');
      }, 500);
    };
    const onTouchEnd = () => {
      if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
      if (isLongPress) {
        art.video.playbackRate = originalRate;
        isLongPress = false;
        tempFastForwardRef.current = false;
        showHint(`${originalRate} 倍速`);
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (isLongPress) e.preventDefault();
    };
    // ArtPlayer 的 contextmenu 组件只在桌面端初始化（移动端构造函数里跳过 init），
    // 长按倍速因而会连带呼出系统原生菜单/气泡。播放器表面没有可用的原生菜单，统一抑制
    const onContextMenu = (e: Event) => e.preventDefault();
    el?.addEventListener('touchstart', onTouchStart, { passive: false });
    el?.addEventListener('touchend', onTouchEnd);
    el?.addEventListener('touchcancel', onTouchEnd);
    el?.addEventListener('touchmove', onTouchMove, { passive: false });
    el?.addEventListener('contextmenu', onContextMenu);

    // 卸载与页面隐藏时保存进度
    const saveOnHide = () => {
      if (document.visibilityState === 'hidden') {
        saveCurrentProgress();
      }
    };
    document.addEventListener('visibilitychange', saveOnHide);

    return () => {
      if (positionControlsRef) positionControlsRef.current = null;
      // 卸载前刷一次最终进度，避免丢失最后几秒。
      // 已自然播完的集数不回写，避免覆盖 onEnded 里清除的「已看完」记录
      try { saveCurrentProgress(); } catch { /* 忽略 */ }
      document.removeEventListener('keydown', shortcuts);
      document.removeEventListener('keyup', shortcutsUp);
      window.removeEventListener(PLAYER_ACTION_EVENT, onPlayerAction);
      if (rightHoldTimer) clearTimeout(rightHoldTimer);
      document.removeEventListener('visibilitychange', saveOnHide);
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
      clearTimeout(stallTimer.current);
      el?.removeEventListener('touchstart', onTouchStart);
      el?.removeEventListener('touchend', onTouchEnd);
      el?.removeEventListener('touchcancel', onTouchEnd);
      el?.removeEventListener('touchmove', onTouchMove);
      el?.removeEventListener('contextmenu', onContextMenu);
      art.video?.removeEventListener('resize', reportVideoHeight);
      el?.removeEventListener('mousemove', showControlsOnPointerMove);
      el?.removeEventListener('mouseleave', hideControlsOnMouseLeave);
      if (controlHideTimer) clearTimeout(controlHideTimer);
      restoreCleanupRef.current?.();
      restoreCleanupRef.current = null;
      Artplayer.CONTROL_HIDE_TIME = ART_DEFAULT_CONTROL_HIDE_MS;
      hlsRef.current?.destroy();
      hlsRef.current = null;
      recoveryRef.current?.dispose();
      getVideoPrefetcher().stop();
      art.destroy();
      artRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // —— 换集：仅切换 HLS 源，不重建播放器（保留网页全屏等状态） ——
  useEffect(() => {
    const active = activeEpisodeRef.current;
    if (active.url === url && active.episodeKey === episodeKey) return;
    saveCurrentProgress();
    activeEpisodeRef.current = { url, episodeKey, onPause };
    loadEpisode(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, episodeKey]);

  useEffect(() => {
    const video = artRef.current?.video as HTMLVideoElement | undefined;
    if (!video || !localSubtitle) return;
    const track = document.createElement('track');
    const objectUrl = URL.createObjectURL(new Blob([localSubtitle], { type: 'text/vtt' }));
    track.kind = 'subtitles';
    track.srclang = 'und';
    track.label = '本地字幕';
    track.src = objectUrl;
    video.appendChild(track);
    track.track.mode = 'showing';
    return () => {
      track.track.mode = 'disabled';
      track.remove();
      URL.revokeObjectURL(objectUrl);
    };
  }, [localSubtitle, url]);

  // —— 广告过滤开关变化：重建 HLS loader（无需重建整个播放器） ——
  const firstAdFilterRef = useRef(true);
  useEffect(() => {
    if (firstAdFilterRef.current) { firstAdFilterRef.current = false; return; }
    if (artRef.current && hlsRef.current) {
      // 用当前实际媒体地址：代理回退生效时切广告过滤不应跳回直连形式
      loadEpisode(currentMediaUrlRef.current || propsRef.current.url);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adFilter]);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full" style={{ WebkitTouchCallout: 'none' }} />
      {showPoster && !error && (
        <div
          className="absolute inset-0 bg-black pointer-events-none"
          style={{
            backgroundImage: 'url(/player-poster.png)',
            backgroundSize: 'contain',
            backgroundPosition: 'center',
            backgroundRepeat: 'no-repeat',
          }}
        />
      )}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 px-4 text-center">
          <p className="text-danger text-sm font-medium">{error}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button className="btn-ghost text-xs !border-white/25 !text-white hover:!bg-white/10" onClick={() => retryRef.current()}>
              ↻ 重试当前源
            </button>
            {onRequestSwitchSource && (
              <button
                className="btn-primary text-xs"
                onClick={() => onRequestSwitchSource(error)}
              >
                一键切换其他高速源
              </button>
            )}
          </div>
        </div>
      )}
      {stalled && !error && onRequestSwitchSource && (
        <button type="button" className="btn-primary absolute right-3 top-3 z-10 text-xs"
          onClick={() => onRequestSwitchSource('当前线路持续缓冲，已打开同集换源建议')}>
          缓冲过久 · 推荐换源
        </button>
      )}
      {showHelp && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setShowHelp(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-white/15 bg-zinc-900/95 p-4 text-xs text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="font-semibold text-sm">⌨ 播放器快捷键</span>
              <button className="text-white/60 hover:text-white" onClick={() => setShowHelp(false)}>✕</button>
            </div>
            <div className="grid grid-cols-2 gap-y-2 gap-x-3 text-[11px]">
              <div className="flex justify-between gap-2"><span className="text-white/60">播放 / 暂停</span><kbd className="rounded bg-white/10 px-1.5 py-0.5">Space</kbd></div>
              <div className="flex justify-between gap-2"><span className="text-white/60">全屏切换</span><kbd className="rounded bg-white/10 px-1.5 py-0.5">F</kbd></div>
              <div className="flex justify-between gap-2"><span className="text-white/60">快进 / 快退</span><kbd className="rounded bg-white/10 px-1.5 py-0.5">← / →</kbd></div>
              <div className="flex justify-between gap-2"><span className="text-white/60">2.5x 快进</span><kbd className="rounded bg-white/10 px-1.5 py-0.5">长按 →</kbd></div>
              <div className="flex justify-between gap-2"><span className="text-white/60">调节音量</span><kbd className="rounded bg-white/10 px-1.5 py-0.5">↑ / ↓</kbd></div>
              <div className="flex justify-between gap-2"><span className="text-white/60">静音开关</span><kbd className="rounded bg-white/10 px-1.5 py-0.5">M</kbd></div>
              <div className="flex justify-between gap-2"><span className="text-white/60">调节倍速</span><kbd className="rounded bg-white/10 px-1.5 py-0.5">[ / ]</kbd></div>
              <div className="flex justify-between gap-2"><span className="text-white/60">高清截图</span><kbd className="rounded bg-white/10 px-1.5 py-0.5">S</kbd></div>
              <div className="flex justify-between gap-2"><span className="text-white/60">画中画</span><kbd className="rounded bg-white/10 px-1.5 py-0.5">P</kbd></div>
              <div className="flex justify-between gap-2"><span className="text-white/60">上 / 下一集</span><kbd className="rounded bg-white/10 px-1.5 py-0.5">Alt+←/→</kbd></div>
            </div>
            <p className="mt-3 text-[10px] text-white/50 text-center">手机端长按画面可临时 3 倍速 · 按 ? 或点击空白关闭</p>
          </div>
        </div>
      )}
      {hint && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-black/70 text-white text-sm px-3 py-1.5 rounded-full pointer-events-none animate-fade-in">
          {hint}
        </div>
      )}
      {autoplayNext && !error && (
        <div className="absolute bottom-16 right-3 text-[10px] text-muted bg-black/50 px-2 py-0.5 rounded pointer-events-none">
          自动连播已开启
        </div>
      )}
    </div>
  );
}
