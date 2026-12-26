'use client';

import { WallpaperMenu } from './wallpaper';
import Link from 'next/link';
import { useEffect, useRef, useState, useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ThemeToggle } from './theme';
import { SourceManagerDrawer } from './source-manager';
import { HistoryPanel } from './history-panel';
import { requestShowDownloadManager } from './download-manager';
import { Icon } from './icon';
import { SearchHistoryDropdown, useSearchHistory } from './search-history';
import { CategoryNav } from './category-nav';
import { UserMenu } from './user-menu';
import { useAuth } from './auth';
import { useFavoriteUpdateCount } from '@/lib/favorite-updates';
import { cn } from '@/lib/utils';
import { useToast } from './toast';

/** 顶部导航：Logo、分类菜单、搜索框（首页外）、历史、设置 */
export function Header({ showSearch = false }: { showSearch?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();
  /** 刷新动效：Logo 旋转中 */
  const [logoSpinning, setLogoSpinning] = useState(false);

  const handleRefresh = useCallback(() => {
    setLogoSpinning(true);
    toast('已刷新', 'success', { duration: 1400 });
    router.refresh();
    const sep = pathname.includes('?') ? '&' : '?';
    router.push(`${pathname}${sep}_=${Date.now()}`, { scroll: false });
    setTimeout(() => setLogoSpinning(false), 1200);
  }, [router, pathname, toast]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  // 观看历史与下载管理只对登录用户开放（服务端 /api/proxy?dl=1 同步要求登录）
  const { verified } = useAuth();
  // 追更红点：有收藏的影片更新了新集
  const favoriteUpdates = useFavoriteUpdateCount();
  /** 小屏「更多」菜单：短视频 / 平台直播 / 频道直播 / 关于 */
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  // 与首页搜索框共用同一套「最近搜索」下拉逻辑
  const searchHistory = useSearchHistory(query);

  const submitSearch = (text: string) => {
    const q = text.trim().slice(0, 100);
    if (!q) return;
    searchHistory.close();
    router.push(`/?s=${encodeURIComponent(q)}`, { scroll: false });
    // 顶栏搜索一并写入最近搜索（此前只有首页会记录）
    searchHistory.record(q);
  };

  const pickHistory = (text: string) => {
    setQuery(text);
    submitSearch(text);
  };

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  return (
    <>
      <header className="glass sticky top-0 z-40 border-b">
        <div className="max-w-6xl lg:max-w-7xl mx-auto px-4 h-14 flex items-center gap-3">
          <button
            type="button"
            onClick={handleRefresh}
            aria-label="刷新页面（点击 Logo）"
            title="刷新页面"
            className="flex items-center shrink-0 rounded-lg p-0.5 hover:bg-hover transition-colors"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icons/icon-512.png"
              alt="LibreTV"
              className={cn(
                'w-7 h-7 rounded-lg transition-transform',
                logoSpinning ? 'animate-[spin_0.9s_ease-in-out]' : 'hover:scale-105'
              )}
            />
          </button>
          <WallpaperMenu />
          <IconButton label="刷新页面" onClick={handleRefresh}>
            <Icon name="refresh" className={cn('w-5 h-5', logoSpinning && 'animate-spin')} />
          </IconButton>

          {/* 分类菜单：手机隐藏、平板按宽度裁剪（电脑端改用左侧竖排，见 side-category-nav.tsx） */}
          <CategoryNav />

          {showSearch && (
            <form
              className="hidden md:block shrink-0 w-44 lg:w-auto lg:flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                submitSearch(query);
              }}
            >
              <div ref={searchHistory.containerRef} className="relative w-full lg:max-w-xl lg:mx-auto">
                <input
                  className={cn(
                    'input w-full h-9',
                    // 展开时：上圆角与外框沿用聚焦样式，底边改为内部分隔线，与下拉拼成同一面板
                    searchHistory.visible &&
                      'rounded-b-none border-accent border-b-line bg-surface-raised focus-visible:ring-0'
                  )}
                  aria-label="搜索影片"
                  placeholder="搜索影片..."
                  value={query}
                  maxLength={100}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    searchHistory.resetActive();
                  }}
                  onFocus={searchHistory.onFocus}
                  onKeyDown={(e) => searchHistory.onKeyDown(e, pickHistory)}
                  role="combobox"
                  aria-expanded={searchHistory.visible}
                  aria-controls="header-search-history"
                  aria-autocomplete="list"
                  aria-activedescendant={
                    searchHistory.visible && searchHistory.activeIndex >= 0
                      ? `header-search-history-${searchHistory.activeIndex}`
                      : undefined
                  }
                />
                {searchHistory.visible && (
                  <SearchHistoryDropdown
                    id="header-search-history"
                    matches={searchHistory.matches}
                    activeIndex={searchHistory.activeIndex}
                    onPick={pickHistory}
                    onRemove={searchHistory.remove}
                    onClearAll={searchHistory.clearAll}
                  />
                )}
              </div>
            </form>
          )}

          <div className="flex-1 sm:hidden" />

          <nav className="hidden md:flex items-center gap-0.5 sm:gap-1 ml-auto">
            <HeaderLink href="/map" active={pathname === '/map'} className="hidden lg:inline-flex" reload>
              世界地图
            </HeaderLink>
            <HeaderLink href="/space" active={pathname === '/space'} className="hidden lg:inline-flex">
              观测宇宙
            </HeaderLink>
            <HeaderLink href="/live" active={pathname === '/live'} className="hidden lg:inline-flex">
              直播
            </HeaderLink>
            <HeaderLink href="/game" active={pathname === '/game'} className="hidden lg:inline-flex" reload>
              游戏
            </HeaderLink>
            <HeaderLink href="/ai" active={pathname === '/ai'} className="hidden lg:inline-flex">
              拥抱AI
            </HeaderLink>
            <HeaderLink href="/comic" active={pathname === '/comic'} className="hidden lg:inline-flex">
              漫画
            </HeaderLink>
            <HeaderLink href="/github" active={pathname === '/github'} className="hidden lg:inline-flex">
              GitHub
            </HeaderLink>
            <HeaderLink href="/short" active={pathname === '/short'} className="hidden lg:inline-flex">
              短视频
            </HeaderLink>
            <HeaderLink href="/platform-live" active={pathname === '/platform-live'} className="hidden lg:inline-flex">
              平台直播
            </HeaderLink>
            <HeaderLink href="/about" active={pathname === '/about'} className="hidden lg:inline-flex">
              关于
            </HeaderLink>
            <div ref={moreRef} className="relative lg:hidden">
              <IconButton label="更多导航" onClick={() => setMoreOpen((v) => !v)}>
                <Icon name="menu" className="w-5 h-5" />
              </IconButton>
              {moreOpen && (
                <div className="absolute right-0 top-full mt-1 w-36 rounded-lg border border-line bg-surface shadow-xl p-1 z-50 animate-fade-in">
                  {[
                    ...(verified ? [{ href: '/downloads', label: '我的片库' }] : []),
                    { href: '/map', label: '世界地图' },
                    { href: '/space', label: '观测宇宙' },
                    { href: '/game', label: '游戏中心' },
                    { href: '/ai', label: '拥抱AI' },
                    { href: '/comic', label: '漫画' },
                    { href: '/github', label: 'GitHub 榜单' },
                    { href: '/short', label: '短视频' },
                    { href: '/platform-live', label: '平台直播' },
                    { href: '/live', label: '频道直播' },
                    { href: '/music', label: '音乐' },
                    { href: '/about', label: '关于' },
                  ].map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={(e) => {
                        setMoreOpen(false);
                        if (item.href === '/game') {
                          e.preventDefault();
                          window.location.href = '/game';
                        }
                      }}
                      className={cn(
                        'block px-2.5 py-2 rounded-md text-sm transition-colors',
                        pathname === item.href
                          ? 'text-content bg-hover'
                          : 'text-muted hover:text-content hover:bg-hover'
                      )}
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              )}
            </div>
            <ThemeToggle />
            {/* 观看历史 / 片库 / 下载管理属账号数据与高带宽操作，未登录不出现 */}
            {verified && (
              <IconButton
                label={favoriteUpdates > 0 ? `我的片库（${favoriteUpdates} 部有更新）` : '我的片库'}
                onClick={() => router.push('/downloads')}
              >
                <span className="relative inline-flex">
                  <Icon name="film" />
                  {favoriteUpdates > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent px-0.5 text-[9px] font-semibold leading-none text-white">
                      {favoriteUpdates > 9 ? '9+' : favoriteUpdates}
                    </span>
                  )}
                </span>
              </IconButton>
            )}
            {verified && (
              <IconButton label="观看历史" onClick={() => setHistoryOpen(true)}>
                <Icon name="clock" />
              </IconButton>
            )}
            {verified && (
              <IconButton label="下载管理" onClick={() => requestShowDownloadManager()}>
                <Icon name="download" />
              </IconButton>
            )}
            <IconButton label="设置" onClick={() => setSettingsOpen(true)}>
              <Icon name="gear" />
            </IconButton>
            <UserMenu />
          </nav>
        </div>
      </header>

      <SourceManagerDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <HistoryPanel open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </>
  );
}

function HeaderLink({
  href,
  active,
  children,
  className,
  reload = false,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
  className?: string;
  /** 强制整页导航：用于依赖较多动态 chunk 的页面，避免客户端路由加载失败 */
  reload?: boolean;
}) {
  const classes = cn(
    'shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-md text-sm transition-colors',
    active ? 'text-content bg-hover' : 'text-muted hover:text-content',
    className
  );

  if (reload) {
    return (
      <a href={href} className={classes}>
        {children}
      </a>
    );
  }

  return (
    <Link href={href} className={classes}>
      {children}
    </Link>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      className="p-1.5 sm:p-2 shrink-0 rounded-md text-muted hover:text-content hover:bg-hover transition-colors"
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}