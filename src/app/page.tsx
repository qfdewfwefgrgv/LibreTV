'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import Link from 'next/link';
import { Header } from '@/components/header';
import { LocalLibraryRow, RecommendSection } from '@/components/douban-section';
import { ForYouRow } from '@/components/for-you';
import { AnimeCalendarRow } from '@/components/anime-calendar-row';
import { ResumeStrip } from '@/components/resume-strip';
import { TonightPickerModal } from '@/components/tonight-picker';
import { DetailModal } from '@/components/detail-modal';
import { AggregatedCard, aggregateResults } from '@/components/video-card';
import { HeroCarousel, type HeroItem } from '@/components/hero-carousel';
import { SideCategoryNav } from '@/components/side-category-nav';
import { useAppStore, resolveSource, isInDisabledSubscription, isSourceDisabled } from '@/lib/store';
import { api } from '@/lib/client-api';
import { filterSearchGroups, type SearchEraFilter } from '@/lib/search-rank';
import { aggregateSearchOutcomes } from '@/lib/search-results';
import type { SearchResultItem, SourceSearchOutcome } from '@/lib/types';
import { SearchHistoryDropdown, useSearchHistory } from '@/components/search-history';
import { cn, formatDisableTtl, validateSourceUrl } from '@/lib/utils';
import { useToast } from '@/components/toast';
import { EmptyState, ErrorState } from '@/components/states';
import { Icon } from '@/components/icon';
import { SiteFooter } from '@/components/site-footer';
import { recordMemory } from '@/lib/user-memory';
import { useAuth } from '@/components/auth';
import { downloadAccountId } from '@/lib/download-storage';
import { addToWatchlist, listWatchlist } from '@/lib/watchlist-store';
import { watchlistItemId } from '@/lib/watchlist';
import { diagnosticReason, recordDiagnostic } from '@/lib/diagnostic-log';

/**
 * 首页：搜索（URL ?s= 驱动，可后退/分享）+ 豆瓣推荐。
 * 搜索状态由 React Query 管理，失败源在结果区顶部以非阻塞方式展示。
 */
/** 搜索结果分批渲染的批大小：一次挂载上千张卡片会明显掉帧 */
const RESULT_PAGE_SIZE = 60;
const NO_STREAM_OUTCOMES: SourceSearchOutcome[] = [];

export default function HomePage() {
  return (
    <Suspense>
      <HomeContent />
    </Suspense>
  );
}

function HomeContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const { verified, user } = useAuth();
  const watchlistOwner = downloadAccountId(verified, user);
  const urlQuery = (searchParams.get('s') || '').trim().slice(0, 100);
  const watchlist = useLiveQuery(() => urlQuery && watchlistOwner ? listWatchlist(watchlistOwner) : [], [Boolean(urlQuery), watchlistOwner]);
  const savedForLater = new Set(watchlist?.filter((item) => item.ownerId === watchlistOwner).map((item) => item.itemId));
  // 顶部分类菜单通过 URL 参数驱动推荐区（电影/剧集 + 标签）
  const catParam = searchParams.get('cat');
  const tagParam = searchParams.get('tag') || undefined;
  const catType = catParam === 'movie' ? 'movie' : catParam === 'tv' ? 'tv' : undefined;
  // 精确订阅所需字段（对齐 live 页的做法）：搜索流式期间逐源写健康度、
  // 打开设置抽屉/历史面板等无关 store 变化，都不应触发首页整树重渲染
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const selectedKeys = useAppStore((s) => s.selectedKeys);
  const yellowFilter = useAppStore((s) => s.yellowFilter);
  const sourceHealth = useAppStore((s) => s.sourceHealth);
  const subscriptions = useAppStore((s) => s.subscriptions);
  const doubanEnabled = useAppStore((s) => s.doubanEnabled);
  const [input, setInput] = useState(urlQuery);
  const [detailItem, setDetailItem] = useState<SearchResultItem | null>(null);
  /** 流式搜索中已结算的源（data 就绪前用于增量渲染） */
  const [stream, setStream] = useState<{ key: string; outcomes: SourceSearchOutcome[] } | null>(null);
  /** 搜索结果默认筛选：过滤 80/90/00 年代老片（2010 年以前）与微短剧，可随时一键切回全部 */
  const [eraFilter, setEraFilter] = useState<SearchEraFilter>('recent15');
  const [hideShortDrama, setHideShortDrama] = useState(true);
  /** 左侧分类菜单是否拉出：拉出时轮播让出左侧空白带，避免菜单压住画面 */
  const [sideNavOpen, setSideNavOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // URL 驱动搜索：?s 变化时回填输入框并恢复默认筛选
  useEffect(() => {
    if (urlQuery) {
      setInput(urlQuery);
      setEraFilter('recent15');
      setHideShortDrama(true);
    }
  }, [urlQuery]);

  // 从顶部分类菜单跳进来时，等推荐区和影库渲染完再滚动过去。
  // Next 导航完成后会把页面滚回顶部，所以延时一次不够，第二次做位置校正。
  useEffect(() => {
    if (!catType) return;
    const scrollToRecommend = () => {
      const el = document.getElementById('recommend');
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY - 64;
      window.scrollTo({ top, behavior: 'smooth' });
    };
    const first = setTimeout(scrollToRecommend, 350);
    const second = setTimeout(() => {
      const el = document.getElementById('recommend');
      if (!el) return;
      // 已经停在推荐区附近就不重复滚动，避免打断正在进行的平滑滚动
      if (Math.abs(el.getBoundingClientRect().top - 64) > 60) {
        scrollToRecommend();
        // 兜底：平滑滚动在部分环境会被禁用，补一次瞬时滚动
        setTimeout(() => {
          const again = document.getElementById('recommend');
          if (!again) return;
          const target = again.getBoundingClientRect().top + window.scrollY - 64;
          if (Math.abs(window.scrollY - target) > 60) window.scrollTo({ top: target });
        }, 600);
      }
    }, 1000);
    return () => {
      clearTimeout(first);
      clearTimeout(second);
    };
  }, [catType, tagParam]);

  // 源名回显：失败/停用提示里显示友好名称而非裸 key
  const sourceName = (key: string) =>
    customAPIs.find((a) => a.key === key)?.name ??
    envSources.find((a) => a.key === key)?.name ??
    key;

  const configuredSources = useMemo(() => {
    // selectedKeys 可能含历史残留的重复 key：按 key 去重，避免同源重复搜索
    const seen = new Set<string>();
    return selectedKeys
      .map((key) => resolveSource({ customAPIs, envSources }, key))
      .filter((s): s is NonNullable<typeof s> => {
        if (!s || !validateSourceUrl(s.url) || seen.has(s.key)) return false;
        seen.add(s.key);
        return true;
      })
      // 所属订阅被整体停用的源同样跳过（无损：各源勾选状态保留，重新启用即恢复）
      .filter((s) => !isInDisabledSubscription({ subscriptions }, s.key));
  }, [customAPIs, envSources, selectedKeys, subscriptions]);
  const selectedSources = useMemo(
    () => configuredSources.filter((source) => !isSourceDisabled({ sourceHealth }, source.key)),
    [configuredSources, sourceHealth],
  );
  const searchKey = useMemo(() => JSON.stringify([urlQuery, configuredSources, yellowFilter]), [urlQuery, configuredSources, yellowFilter]);
  const streamedOutcomes = stream?.key === searchKey ? stream.outcomes : NO_STREAM_OUTCOMES;
  const disabledSources = useMemo(
    () => selectedKeys.filter((key) => isSourceDisabled({ sourceHealth }, key)),
    [selectedKeys, sourceHealth]
  );
  // 来自已关闭订阅的源：勾选状态还在，但本次搜索用不到，必须明确告知
  const offSubscriptionSources = useMemo(
    () =>
      selectedKeys.filter(
        (key) => !isSourceDisabled({ sourceHealth }, key) && isInDisabledSubscription({ subscriptions }, key)
      ),
    [selectedKeys, sourceHealth, subscriptions]
  );

  const searchQuery = useQuery({
    queryKey: ['search', searchKey],
    queryFn: ({ signal }) => {
      setStream({ key: searchKey, outcomes: [] });
      return api.search(urlQuery, selectedSources, yellowFilter, {
        signal,
        // 逐源结算即更新：结果边搜边渲染，同时滚动健康度
        onSource: (outcome) => {
          if (signal.aborted) return;
          setStream((prev) => prev?.key === searchKey
            ? { key: searchKey, outcomes: [...prev.outcomes, outcome] } : prev);
          for (const ev of useAppStore.getState().recordSourceHealth([outcome])) {
            toast(
              ev.permanent
                ? `「${sourceName(ev.key)}」多次失败，已停止参与搜索，可在设置中恢复`
                : `「${sourceName(ev.key)}」连续超时/失败，已停用 ${formatDisableTtl(ev.ttlMs ?? 0)}`,
              'warning'
            );
          }
        },
      });
    },
    enabled: Boolean(urlQuery) && selectedSources.length > 0,
    retry: false,
    staleTime: ({ state }) => state.data?.incomplete || state.data?.failures.length ? 15_000 : 300_000,
  });

  // 共用服务器影库已撤掉。轮播改用豆瓣热门，本机已下载的片子在下方「我的影库」本地播放。
  const heroFallback = useQuery({
    queryKey: ['douban', 'movie', '热门', 'hero'],
    queryFn: ({ signal }) => api.douban('movie', '热门', 0, 12, signal),
    enabled: doubanEnabled && !urlQuery,
    staleTime: 300_000,
  });

  // 最近搜索改为搜索框下拉（聚焦展开、按输入过滤），不再常驻首屏
  const searchHistory = useSearchHistory(input);

  const runSearch = (q: string) => {
    const query = q.trim().slice(0, 100);
    if (!query) {
      toast('请输入搜索内容', 'info');
      inputRef.current?.focus();
      return;
    }
    if (selectedSources.length === 0) {
      toast('请先在设置中添加并勾选点播源', 'warning');
      return;
    }
    if (query === urlQuery) {
      if (!searchQuery.isFetching) void searchQuery.refetch();
      return;
    }
    router.push(`/?s=${encodeURIComponent(query)}`, { scroll: false });
    searchHistory.record(query);
    recordMemory({
      id: `search:${query.toLowerCase()}`,
      kind: 'search',
      title: query,
      detail: '站内搜片',
      href: `/?s=${encodeURIComponent(query)}`,
    });
  };

  const pickHistory = (text: string) => {
    setInput(text);
    searchHistory.close();
    runSearch(text);
  };

  const isSearching = Boolean(urlQuery) && searchQuery.isFetching && !searchQuery.data;
  // 聚合数据未就绪时，用已结算源的结果按新片/热度实时排序并增量渲染（健康源不再等坏源超时）
  const streamedResults = useMemo(
    () => aggregateSearchOutcomes(streamedOutcomes, urlQuery, yellowFilter),
    [streamedOutcomes, urlQuery, yellowFilter]
  );
  const list = useMemo(
    () => searchQuery.data?.list ?? (isSearching ? streamedResults.list : []),
    [searchQuery.data, isSearching, streamedResults.list]
  );
  const failures = searchQuery.data?.failures ?? streamedResults.failures;
  const incomplete = searchQuery.data?.incomplete;
  const finalFailedSources = searchQuery.data?.failures.length ?? 0;
  useEffect(() => {
    if (searchQuery.isError || incomplete) {
      recordDiagnostic('search-error', { feature: 'search', reason: diagnosticReason(searchQuery.error) });
    } else if (finalFailedSources) {
      recordDiagnostic('search-partial', { feature: 'search', affected: finalFailedSources });
    }
  }, [searchQuery.error, searchQuery.errorUpdatedAt, searchQuery.isError, searchQuery.dataUpdatedAt, incomplete, finalFailedSources]);
  const retrySearch = () => {
    if (selectedSources.length && !searchQuery.isFetching) void searchQuery.refetch();
  };
  const clearResultFilters = () => {
    setEraFilter('all');
    setHideShortDrama(false);
  };
  // 跨源同名聚合：同名影片合并为一张卡片，展开后可选择具体来源
  const allGroups = useMemo(() => aggregateResults(list), [list]);
  const filterResult = useMemo(
    () => filterSearchGroups(allGroups, { wd: urlQuery, era: eraFilter, hideShortDrama }),
    [allGroups, urlQuery, eraFilter, hideShortDrama]
  );
  const groups = filterResult.filtered;

  // 换关键词或筛选时回到首批，后续片源返回时保留已展开的结果。
  const [visibleCount, setVisibleCount] = useState(RESULT_PAGE_SIZE);
  const visibleGroups = useMemo(() => groups.slice(0, visibleCount), [groups, visibleCount]);
  useEffect(() => setVisibleCount(RESULT_PAGE_SIZE), [searchKey, eraFilter, hideShortDrama]);

  const heroItems = useMemo<HeroItem[]>(() => {
    return (heroFallback.data?.items ?? []).slice(0, 6).map((d) => ({
      key: `douban-${d.id}`,
      title: d.title,
      cover: d.cover,
      rating: d.rating,
      ctaLabel: '搜索播放',
      onSelect: () => {
        setInput(d.title);
        runSearch(d.title);
      },
    }));
    // runSearch 每次渲染都是新函数，这里刻意只依赖数据本身：重建 items 是廉价的，
    // 而 HeroCarousel 按 key 串判断「数据是否真的换了」，不会因此被按回第一张
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heroFallback.data]);

  return (
    <div className="min-h-screen flex flex-col">
      {/* 首页整页背景：由《海贼王1180集》抽帧生成，纱的浓淡随亮/暗主题（见 globals.css） */}
      <div className="page-backdrop" aria-hidden />
      <Header showSearch />

      <main className="relative flex-1 max-w-6xl w-full mx-auto px-4 py-6">
        {/* 搜索区：电脑端搜索框已移到顶栏居中，这里只保留平板和手机 */}
        <section className={cn('flex flex-col items-center lg:hidden', urlQuery ? 'mb-6' : 'mt-8 mb-6')}>
          {!urlQuery && (
            <header className="text-center mb-6">
              <h1 className="text-4xl sm:text-5xl font-bold brand-gradient">LibreTV</h1>
              <p className="mt-2 text-xs text-muted">多源聚合搜索 · 下载后可本地观看 · 无广告</p>
            </header>
          )}
          {urlQuery && <h1 className="sr-only">LibreTV 视频搜索</h1>}
          {/* 定位容器比胶囊宽一圈：浮层按它的宽度对齐，接缝处不会与胶囊边框错位 1px */}
          <div ref={searchHistory.containerRef} className="relative w-full max-w-2xl">
            <form
              className="w-full"
              onSubmit={(e) => {
                e.preventDefault();
                runSearch(input);
              }}
            >
              {/* 输入框与搜索按钮合并为一个胶囊：内部无边框，焦点态由容器统一表达；
                  下拉展开时改为「上圆下直」并隐去底边，与下方浮层拼成同一个面板 */}
              <div
                className={cn(
                  // 12px 圆角矩形（非胶囊）：收起态与展开态共用同一组上圆角，
                  // 展开时输入框这部分形状完全不发生变化，上下圆角也与下拉保持一致；
                  // 右侧与上下不留内边距，由搜索按钮拉伸填满、与搜索框边缘贴合
                  'flex items-stretch min-h-12 pl-4 border',
                  'transition-[background-color,border-color,border-radius] duration-200',
                  searchHistory.visible
                    ? // 展开时：外框（含上圆角）沿用输入框的聚焦样式不变，只把底边改为内部分隔线，
                      // 使输入区在展开状态下仍是边界清晰的独立输入框，而非与列表糊成一片
                      'rounded-t-xl rounded-b-none border-accent border-b-line bg-surface-raised'
                    : 'rounded-xl border-line bg-chip focus-within:border-accent focus-within:ring-1 focus-within:ring-accent/40'
                )}
              >
                <input
                  ref={inputRef}
                  className="flex-1 min-w-0 pr-2 bg-transparent text-sm text-content placeholder:text-faint focus:outline-none"
                  placeholder="输入影片名称..."
                  value={input}
                  maxLength={100}
                  onChange={(e) => {
                    setInput(e.target.value);
                    searchHistory.resetActive();
                  }}
                  onFocus={searchHistory.onFocus}
                  onKeyDown={(e) => searchHistory.onKeyDown(e, pickHistory)}
                  role="combobox"
                  aria-label="搜索影片"
                  aria-expanded={searchHistory.visible}
                  aria-controls="home-search-history"
                  aria-autocomplete="list"
                  aria-activedescendant={
                    searchHistory.visible && searchHistory.activeIndex >= 0
                      ? `home-search-history-${searchHistory.activeIndex}`
                      : undefined
                  }
                />
                {input && (
                  <button
                    type="button"
                    className="shrink-0 self-center mr-1 p-1.5 rounded-full text-faint hover:text-content hover:bg-hover transition-colors"
                    onClick={() => {
                      setInput('');
                      searchHistory.resetActive();
                      inputRef.current?.focus();
                    }}
                    aria-label="清空"
                  >
                    <Icon name="close" className="w-4 h-4" />
                  </button>
                )}
                {/* 主操作按钮：贴合搜索框右端——右侧圆角跟随容器、左侧直角，展开时右下角
                    跟着容器一起改直角；按压改用亮度反馈（缩放会让贴合边缘露出缝隙） */}
                <button
                  type="submit"
                  className={cn(
                    'btn-primary shrink-0 px-4 font-medium transition-[background-color,filter] active:brightness-90',
                    '!rounded-l-none',
                    searchHistory.visible ? '!rounded-tr-xl !rounded-br-none' : '!rounded-r-xl'
                  )}
                >
                  <Icon name="search" className="w-4 h-4" />
                  搜索
                </button>
              </div>
            </form>

            {/* 最近搜索：与输入框无缝拼接；浮层不占文档流，出现/消失不会顶动下方内容 */}
            {searchHistory.visible && (
              <SearchHistoryDropdown
                id="home-search-history"
                matches={searchHistory.matches}
                activeIndex={searchHistory.activeIndex}
                onPick={pickHistory}
                onRemove={searchHistory.remove}
                onClearAll={searchHistory.clearAll}
              />
            )}
          </div>
        </section>

        {/* 顶部大轮播：本地影库优先（点开即播），影库为空时退回豆瓣热门（点了就搜） */}
        {!urlQuery && heroItems.length > 0 && (
          <div
            className={cn(
              'relative transition-[padding] duration-300 ease-out',
              // 收起时留窄带容纳把手；拉出时加宽，轮播画面随之右移，不会被压住
              sideNavOpen ? 'lg:pl-14' : 'lg:pl-4'
            )}
          >
            {/* 电脑端左侧竖排分类：占据让出的空白带，悬停/点击向右拉出 */}
            <SideCategoryNav onExpandedChange={setSideNavOpen} />
            <HeroCarousel items={heroItems} />
          </div>
        )}

        {/* 搜索结果 */}
        {urlQuery && (
          <section aria-label="搜索结果" className="mb-10">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="section-heading text-muted">
                “<span className="text-content">{urlQuery}</span>” 的搜索结果
                {isSearching ? (
                  <span className="text-faint">
                    （已就绪 {streamedOutcomes.length}/{selectedSources.length} 个源…）
                  </span>
                ) : (
                  searchQuery.data && (
                    <span className="text-faint">
                      （{groups.length} 部影片 · {list.length} 条结果{failures.length > 0 && `，${failures.length} 个源失败`}）
                    </span>
                  )
                )}
              </h2>
              {allGroups.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {(
                    [
                      ['recent15', '2010后'],
                      ['recent5', '近5年'],
                      ['all', '全部年代'],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setEraFilter(value)}
                      className={cn(
                        'rounded-full border px-2.5 py-1 transition-colors',
                        eraFilter === value
                          ? 'border-accent bg-accent/15 text-accent font-medium'
                          : 'border-line bg-chip text-muted hover:text-content'
                      )}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setHideShortDrama((v) => !v)}
                    className={cn(
                      'rounded-full border px-2.5 py-1 transition-colors',
                      hideShortDrama
                        ? 'border-accent bg-accent/15 text-accent font-medium'
                        : 'border-line bg-chip text-muted hover:text-content'
                    )}
                    title="默认隐藏采集站里的微短剧，点击可切换"
                  >
                    {hideShortDrama ? '已滤短剧' : '含短剧'}
                  </button>
                </div>
              )}
            </div>

            {(filterResult.autoRelaxedEra || filterResult.autoRelaxedShort) && (
              <p className="mb-3 rounded-lg bg-chip px-3 py-1.5 text-xs text-muted">
                {filterResult.autoRelaxedEra && filterResult.autoRelaxedShort
                  ? '当前筛选没有匹配项，已显示其他年代及短剧结果。'
                  : filterResult.autoRelaxedEra
                    ? '当前年代没有匹配项，已显示其他年代的结果。'
                    : '当前结果均为短剧，已显示短剧结果。'}
              </p>
            )}

            {(filterResult.hiddenOldCount > 0 || filterResult.hiddenShortCount > 0) && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-chip px-3 py-1.5 text-xs text-faint">
                <span>
                  已按新片优先排序并自动过滤
                  {filterResult.hiddenOldCount > 0 && ` ${filterResult.hiddenOldCount} 部老片（${eraFilter === 'recent5' ? '5年前' : '2010年前'}）`}
                  {filterResult.hiddenOldCount > 0 && filterResult.hiddenShortCount > 0 && '、'}
                  {filterResult.hiddenShortCount > 0 && ` ${filterResult.hiddenShortCount} 部微短剧`}
                </span>
                <button
                  type="button"
                  className="text-accent hover:underline"
                  onClick={clearResultFilters}
                >
                  显示全部
                </button>
              </div>
            )}

            {(failures.length > 0 || incomplete || (searchQuery.isError && list.length > 0)) && (
              <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-chip px-3 py-2 text-xs">
                <span className="text-faint">
                  {incomplete || searchQuery.isError ? '搜索连接中断，已收到的结果仍可查看' : '部分点播源请求失败'}
                </span>
                {failures.map((f) => (
                  <span key={f.sourceKey} className={f.timedOut ? 'text-warning' : 'text-faint'}>
                    {f.timedOut ? '⏱' : '✗'} {sourceName(f.sourceKey)}
                    {f.timedOut ? ' 超时' : ''}
                  </span>
                ))}
                {selectedSources.length > 0 && (
                  <button type="button" className="ml-auto text-accent hover:underline disabled:text-faint"
                    disabled={searchQuery.isFetching} onClick={retrySearch}>
                    {searchQuery.isFetching ? '搜索中…' : '重试搜索'}
                  </button>
                )}
              </div>
            )}

            {disabledSources.length > 0 && (
              <div className="mb-3 text-xs text-faint bg-chip rounded-lg px-3 py-2">
                {disabledSources.length} 个源因连续超时/失败已暂停参与搜索（临时停用的到期自动恢复，
                长期停用的需在设置中手动恢复）：{disabledSources.map((key) => sourceName(key)).join('、')}
              </div>
            )}

            {offSubscriptionSources.length > 0 && (
              <div className="mb-3 text-xs text-faint bg-chip rounded-lg px-3 py-2">
                {offSubscriptionSources.length} 个源所属的订阅已停用，未参与本次搜索（在设置 → 数据源订阅中可重新启用）：
                {offSubscriptionSources.map((key) => sourceName(key)).join('、')}
              </div>
            )}

            {groups.length > 0 ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
                  {visibleGroups.map((group, i) => {
                    const item = group.items[0];
                    const saved = group.items.some((entry) => savedForLater.has(watchlistItemId(entry)));
                    const source = selectedSources.find((entry) => entry.key === item.sourceKey);
                    const add = async () => {
                      if (!watchlistOwner) return;
                      try {
                        const result = await addToWatchlist(watchlistOwner, {
                          sourceKey: item.sourceKey, vodId: item.vodId, title: group.name,
                          sourceUrl: source?.url ?? item.sourceUrl, detail: source?.detail,
                        });
                        if (result === 'added') toast('已加入稍后再看', 'success');
                        else if (result !== 'exists') toast(result === 'limit' ? '待看清单已满' : '无法保存这部影片', 'warning');
                      } catch {
                        toast('未能保存影片，请重试', 'error');
                      }
                    };
                    return (
                      // 外层负责入场动画，卡片自身保留悬停效果。
                      <div
                        key={group.key}
                        className="anim-rise"
                        style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}
                      >
                        <AggregatedCard group={group} sources={selectedSources} onOpen={setDetailItem}
                          watchlistAction={watchlistOwner && (saved ? (
                            <Link href="/downloads?tab=watchlist" className="btn-ghost btn-sm text-accent">已加入稍后再看</Link>
                          ) : (
                            <button type="button" className="btn-ghost btn-sm" onClick={() => void add()}>稍后再看</button>
                          ))} />
                      </div>
                    );
                  })}
                </div>
                {groups.length > visibleCount && (
                  <div className="flex justify-center mt-4">
                    <button
                      className="btn-ghost btn-sm"
                      onClick={() => setVisibleCount((v) => v + RESULT_PAGE_SIZE)}
                    >
                      加载更多（还有 {groups.length - visibleCount} 部）
                    </button>
                  </div>
                )}
              </>
            ) : isSearching ? (
              <ResultsSkeleton />
            ) : searchQuery.isError ? (
              <ErrorState
                message={searchQuery.error instanceof Error ? searchQuery.error.message : '搜索暂时失败'}
                onRetry={selectedSources.length > 0 ? retrySearch : undefined}
                retryLabel="重试搜索"
              />
            ) : selectedSources.length === 0 ? (
              <NoSourceGuide hasSources={customAPIs.length > 0 || envSources.length > 0} />
            ) : incomplete || failures.length > 0 ? (
              <EmptyState icon="search" title="暂时没有可显示的结果" description="本次搜索未能从所有片源取得结果。" className="!py-16" />
            ) : (
              <EmptyState
                icon="search"
                title="没有找到匹配的结果"
                description="请尝试其他关键词或更换点播源"
                className="!py-16"
              />
            )}
          </section>
        )}

        {/* 首页推荐（有搜索时隐藏）：先展示继续观看/记忆快返与本地影库，再展示远程榜单 */}
        {!urlQuery && (
          <>
            <ResumeStrip onOpenPicker={() => setPickerOpen(true)} />
            <LocalLibraryRow />
            {/* 猜你喜欢：按本地记录的观看分类推送同类内容，无记录时不显示 */}
            <ForYouRow
              onPick={(title) => {
                setInput(title);
                runSearch(title);
              }}
            />
            {/* 今日追番 · 每日放送：点新番直接搜索开播 */}
            {doubanEnabled && (
              <AnimeCalendarRow
                onPick={(title) => {
                  setInput(title);
                  runSearch(title);
                }}
              />
            )}
            <RecommendSection
              initialType={catType}
              initialTag={tagParam}
              onPick={(title) => {
                setInput(title);
                runSearch(title);
              }}
            />
          </>
        )}
      </main>

      <SiteFooter />

      <DetailModal item={detailItem} onClose={() => setDetailItem(null)} />
      <TonightPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(title) => {
          setInput(title);
          runSearch(title);
        }}
      />
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {Array.from({ length: 6 }).map((_, i) => (
        // 结构对齐真实结果卡（左侧缩略图 + 右侧文字块），避免占位与真实卡片形状不符
        <div key={i} className="card flex h-28 overflow-hidden">
          <div className="w-[105px] sm:w-[120px] shrink-0 skeleton" />
          <div className="flex-1 p-2.5 space-y-2">
            <div className="h-4 w-3/4 rounded skeleton" />
            <div className="h-3 w-1/2 rounded skeleton" />
            <div className="h-3 w-full rounded skeleton" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** 无点播源 / 未勾选点播源时的引导（替代旧版首屏静默空白） */
function NoSourceGuide({ hasSources = false }: { hasSources?: boolean }) {
  return (
    <div className="border border-dashed border-line rounded-xl p-10 text-center max-w-lg mx-auto">
      <h3 className="text-content font-medium mb-2">{hasSources ? '尚未勾选点播源' : '先添加一个点播源'}</h3>
      <p className="text-sm text-muted leading-relaxed">
        {hasSources ? (
          <>点击右上角「设置」，勾选要参与搜索的点播源后重新搜索。</>
        ) : (
          <>
            LibreTV 不内置任何采集站。点击右上角「设置 → 添加 API」，填入一个
            Apple CMS 采集站地址（如 <code className="text-accent text-xs">https://example.com/api.php/provide/vod</code>），
            勾选后即可开始搜索。
          </>
        )}
      </p>
    </div>
  );
}

