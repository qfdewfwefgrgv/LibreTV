'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/client-api';
import type { SourceConfig, SearchResultItem } from '@/lib/types';
import { buildWatchUrl, cn } from '@/lib/utils';
import { formatProbeEta, formatProbeKbps, formatProbeSize, probeStream } from '@/lib/stream-probe';
import { useAppStore, resolveSource } from '@/lib/store';
import { findSwitchEpisode, pickSwitchTitle } from '@/lib/source-switch';
import { diagnosticReason, recordDiagnostic } from '@/lib/diagnostic-log';
import { Icon } from './icon';
import { SmartImage } from './smart-image';
import { EmptyState, LoadingState } from './states';
import { useFocusTrap } from './use-focus-trap';

/**
 * 换源面板：跨源按标题搜索 → 匹配同名/同前缀资源 → 并发**实测分片吞吐与整集体积**
 * → 按真实下载速度排序展示。
 * 切换时保留当前集数索引（旧版 switchToResource 逻辑的去 DOM 化重写）。
 *
 * 排序口径为什么从「详情接口 ms」改成「KB/s」：ms 只代表源站 API 应答快，
 * 不代表能下得动——免费采集源普遍按 IP 限速，接口 200ms 返回、拉流 100KB/s
 * 的源很常见；而且同片不同源码率差数倍（3000k/800k），3.3GB 与 1.1GB 的等待
 * 时间完全不同，所以体积和 ETA 要一起显示出来。
 */

interface Candidate {
  source: SourceConfig;
  result: SearchResultItem;
  ms?: number;
  ok?: boolean;
  episodes?: number;
  episode?: ReturnType<typeof findSwitchEpisode>;
  /** 实测并行吞吐 KB/s，0 = 没测出来 */
  kbps?: number;
  /** 该集预估体积 MB，0 = 源站不给 Content-Range */
  sizeMB?: number;
  probeError?: string;
}

export function SwitchSourceModal({
  currentTitle,
  currentYear,
  currentSourceKey,
  currentVodId,
  currentIndex,
  currentEpisodeLabel,
  getPosition,
  onClose,
}: {
  currentTitle: string;
  currentYear?: string;
  currentSourceKey: string;
  currentVodId: string;
  currentIndex: number;
  currentEpisodeLabel?: string;
  getPosition: () => number;
  onClose: () => void;
}) {
  const selectedKeys = useAppStore((s) => s.selectedKeys);
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const yellowFilter = useAppStore((s) => s.yellowFilter);
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const router = useRouter();
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [phase, setPhase] = useState<'searching' | 'testing' | 'done'>('searching');
  const [searchError, setSearchError] = useState(false);
  /** 封面加载失败记录（按卡片 key）；失败后降级为占位图标，避免破图 */
  const [imgFailed, setImgFailed] = useState<Record<string, boolean>>({});
  const panelRef = useRef<HTMLDivElement>(null);

  // 打开时把焦点移入弹窗、Tab 圈闭在弹窗内、关闭后归还焦点
  useFocusTrap(true, panelRef);

  const sources = useMemo(() => {
    // selectedKeys 可能含历史残留的重复 key：按 key 去重，避免同源重复搜索/测速与 React key 撞车
    const seen = new Set<string>();
    return selectedKeys
      .map((key) => resolveSource({ customAPIs, envSources }, key))
      .filter((s): s is SourceConfig => {
        if (!s || seen.has(s.key)) return false;
        seen.add(s.key);
        return true;
      });
  }, [selectedKeys, customAPIs, envSources]);

  useEffect(() => {
    // 弹窗打开期间锁定背景滚动；Esc 关闭（与其它弹窗一致）
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  useEffect(() => {
    // 关闭弹窗时中止在途请求：否则 N 个源的搜索 + N 个详情测速会继续占用网络与后端
    const controller = new AbortController();
    let cancelled = false;

    (async () => {
      // 1) 并行搜索所有选中源
      setPhase('searching');
      setCandidates([]);
      setSearchError(false);
      try {
        const { list } = sources.length
          ? await api.search(currentTitle, sources, yellowFilter, { signal: controller.signal })
          : { list: [] };
        if (cancelled) return;

        const matched: Candidate[] = [];
        for (const s of sources) {
          const hits = list.filter((r) => r.sourceKey === s.key);
          const exact = s.key === currentSourceKey
            ? hits.find((item) => item.vodId === currentVodId)
            : pickSwitchTitle(currentTitle, currentYear, hits);
          if (exact) matched.push({ source: s, result: exact });
        }

        // 2) 并发实测：详情接口耗时 + 当前集的真实吞吐与体积
        setPhase('testing');
        let cursor = 0;
        const testNext = async () => {
          while (!cancelled && cursor < matched.length) {
            const c = matched[cursor++];
            const r = await api.detailSpeed(c.result.vodId, c.source, controller.signal);
            if (cancelled) return;
            c.ok = r.ok;
            c.ms = r.ms;
            c.episodes = r.detail?.episodes.length ?? 0;
            c.episode = r.detail && findSwitchEpisode(r.detail, currentIndex, currentEpisodeLabel);
            // 先出一版结果，别让最慢的源把整个面板拖到全测完才可见
            setCandidates([...matched]);

            if (!c.episode || c.source.key === currentSourceKey) continue;
            const p = await probeStream(c.episode.url, { signal: controller.signal });
            if (cancelled) return;
            c.kbps = p.kbps;
            c.sizeMB = p.sizeMB;
            c.probeError = p.ok ? undefined : p.error;
            setCandidates([...matched]);
          }
        };
        await Promise.all(Array.from({ length: Math.min(4, matched.length) }, testNext));
        if (cancelled) return;
        setCandidates(matched);
        setPhase('done');
      } catch (err) {
        // 主动中止不算失败，不提示
        const aborted = err instanceof DOMException && err.name === 'AbortError';
        if (!cancelled && !aborted) {
          recordDiagnostic('source-switch-error', { feature: 'playback', reason: diagnosticReason(err) });
          setSearchError(true);
          setPhase('done');
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [currentTitle, currentYear, currentSourceKey, currentVodId, currentIndex, currentEpisodeLabel, sources, yellowFilter]);

  const sorted = [...candidates].sort((a, b) => {
    const kA = a.episode ? (a.kbps ?? 0) : -1;
    const kB = b.episode ? (b.kbps ?? 0) : -1;
    if (kA !== kB) return kB - kA;
    const msA = a.ok ? a.ms ?? 99_999 : 99_999;
    const msB = b.ok ? b.ms ?? 99_999 : 99_999;
    return msA - msB;
  });
  const best = sorted.find((c) => c.source.key !== currentSourceKey && c.episode && (c.kbps ?? 0) > 0);

  const switchTo = (c: Candidate) => {
    if (!c.episode || c.source.key === currentSourceKey) return;
    const position = getPosition();
    onClose(); // 先关闭面板，避免路由参数变化后弹窗残留旧数据
    router.push(
      buildWatchUrl({
        sourceKey: c.source.key,
        vodId: c.result.vodId,
        index: c.episode.index,
        title: currentTitle,
        sourceUrl: c.source.url,
        detail: c.source.detail,
        switchAt: Number.isFinite(position) && position >= 0 ? Math.round(position * 1000) / 1000 : undefined,
      })
    );
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-start justify-center overflow-y-auto bg-black/80 py-10 px-4 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="bg-surface-raised rounded-xl w-full max-w-3xl shadow-2xl p-5 animate-slide-up outline-none"
        role="dialog"
        aria-modal="true"
        aria-label={`换源：${currentTitle}`}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-content truncate" title={currentTitle}>
              {currentTitle}
            </h2>
            <p className="text-xs text-faint">
              {phase === 'searching'
                ? '正在搜索各资源...'
                : phase === 'testing'
                  ? '正在测试各资源速率...'
                  : `${currentEpisodeLabel || `第 ${currentIndex + 1} 集`} · ${sorted.filter((c) => c.episode && c.source.key !== currentSourceKey).length} 条备选线路`}
            </p>
          </div>
          <button className="p-1.5 rounded-md text-muted hover:text-content hover:bg-hover" onClick={onClose} aria-label="关闭">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {phase !== 'done' && !sorted.length ? (
          <LoadingState label={phase === 'searching' ? '搜索各资源中...' : '测速中...'} />
        ) : sorted.length === 0 ? (
          <EmptyState variant="plain" title={searchError ? '暂时无法搜索备选线路' : '其他点播源未找到同名资源'} />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {sorted.map((c) => {
              const isCurrent = c.source.key === currentSourceKey;
              const canSwitch = !isCurrent && Boolean(c.episode);
              const status = isCurrent ? '当前线路' : c.ok === undefined ? '检查中'
                : !c.ok ? '详情失败' : !c.episode ? '缺少本集'
                  : c.kbps === undefined ? '测速中' : c.kbps > 0 ? formatProbeKbps(c.kbps) : '未测通';
              const cardKey = `${c.source.key}_${c.result.vodId}`;
              const img = c.result.pic;
              const coverFailed = imgFailed[cardKey] ?? false;
              return (
                <button
                  key={`${c.source.key}_${c.result.vodId}`}
                  className={cn('text-left group relative rounded-lg overflow-hidden bg-card transition-transform', canSwitch && 'hover:scale-[1.03] cursor-pointer')}
                  aria-label={`${c.source.name} · ${status}`}
                  onClick={() => switchTo(c)}
                  disabled={!canSwitch}
                >
                  <div className="relative aspect-[2/3] bg-chip">
                    {img && !coverFailed ? (
                      <SmartImage
                        url={c.result.pic}
                        mode={imageProxyMode}
                        customProxy={customImageProxy}
                        alt={c.result.name}
                        className="w-full h-full object-cover"
                        onExhausted={() => setImgFailed((prev) => ({ ...prev, [cardKey]: true }))}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-faint">
                        <Icon name="link" className="w-6 h-6" />
                      </div>
                    )}
                    <span
                      className={cn(
                        'absolute top-1.5 right-1.5 tag',
                        !c.ok
                          ? 'bg-danger-solid/85 text-white'
                          : !(c.kbps ?? 0)
                            ? 'bg-chip/85 text-muted'
                            : c.kbps! >= 500
                              ? 'bg-success-solid/85 text-white'
                              : c.kbps! >= 150
                                ? 'bg-warning-solid/85 text-white'
                                : 'bg-danger-solid/85 text-white'
                      )}
                      title={
                        c.probeError ||
                        (!c.ok
                          ? undefined
                          : c.kbps === undefined
                            ? '测速中'
                            : c.kbps
                              ? `详情接口 ${c.ms ?? '?'}ms`
                              : '该源未能测出有效速度')
                      }
                    >
                      {/* 用 === undefined 判「还没测完」，不能用 falsy —— 否则 0/NaN 会永远显示测速中 */}
                      {status}
                    </span>
                    {best === c && (
                      <span className="absolute top-1.5 left-1.5 tag bg-accent/90 text-on-accent">推荐</span>
                    )}
                    {isCurrent && (
                      <span className="absolute inset-x-0 bottom-0 bg-accent/90 text-on-accent text-xs text-center py-1">当前播放</span>
                    )}
                  </div>
                  <div className="p-2">
                    <div className="text-xs font-medium text-content truncate" title={c.source.name}>
                      {c.source.name}
                    </div>
                    <div className="text-xs text-faint mt-0.5">
                      {c.episodes ? `${c.episodes} 集` : '无资源'}
                      {c.sizeMB ? ` · ${formatProbeSize(c.sizeMB)}` : ''}
                    </div>
                    {c.sizeMB && c.kbps ? (
                      <div className="text-[11px] text-faint truncate">
                        下载整集{formatProbeEta(c.sizeMB, c.kbps)}
                      </div>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
