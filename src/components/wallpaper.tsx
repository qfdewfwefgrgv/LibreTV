'use client';
import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { Icon } from './icon';
import {
  DEFAULT_WALLPAPER,
  WALLPAPERS,
  WALLPAPER_GROUPS,
  compressImage,
  getWallpaper,
  setWallpaper,
  type WallpaperPreset,
} from '@/lib/wallpaper';

/** 旧版 icon.tsx 不含 image 图标，壁纸组件自带一个，避免依赖图标枚举改动 */
function ImageIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className ?? 'w-5 h-5'}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="2" strokeWidth={1.8} />
      <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor" stroke="none" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M21 15l-5-5L5 21" />
    </svg>
  );
}

/** 动态壁纸的预览渐变（与 wallpaper.css 里的 .wp-layer 动画配色保持一致） */
const ANIM_PREVIEW: Record<string, string> = {
  aurora: 'linear-gradient(135deg,#0b1f3a,#1c6b6b 45%,#7b3fa0)',
  stars: 'radial-gradient(circle at 30% 22%,#fff 0 1px,transparent 2px),radial-gradient(circle at 68% 64%,#fff 0 1px,transparent 2px),linear-gradient(160deg,#0a0f24,#1b2a4a)',
  breath: 'linear-gradient(135deg,#3b1d4a,#6b2c4a 50%,#8a5a2b)',
};
/** 背景层：始终挂在 DOM 上，由 html[data-wp*] 与 CSS 变量决定是否显示 */
export function WallpaperLayer() {
  useEffect(() => {
    // 首屏同步脚本已设过一次，这里兜底（隐私模式下 localStorage 不可用时也无副作用）
    setWallpaper(getWallpaper());
  }, []);
  return <div className="wp-layer" aria-hidden />;
}
export function WallpaperMenu() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<WallpaperPreset['group'] | '自定义'>('日漫');
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState<WallpaperPreset>(DEFAULT_WALLPAPER);
  const [pos, setPos] = useState({ top: 70, left: 8, width: 416, mobile: false });
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setCurrent(getWallpaper());
  }, []);
  const updatePos = () => {
    const btn = btnRef.current;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const mobile = window.innerWidth < 640;
    const width = Math.min(416, window.innerWidth - 16);
    const top = Math.max(8, Math.round(r.bottom + 8));
    const left = mobile ? 8 : Math.min(Math.max(8, Math.round(r.left)), Math.max(8, window.innerWidth - width - 8));
    setPos({ top, left, width, mobile });
  };
  useEffect(() => {
    if (!open) return;
    updatePos();
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || dialogRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePos);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePos);
    };
  }, [open]);
  const choose = (preset: WallpaperPreset) => {
    setWallpaper(preset);
    setCurrent(preset);
  };
  const keyword = query.trim().toLowerCase();
  const list = WALLPAPERS.filter(
    (p) => p.group === tab && (!keyword || p.label.toLowerCase().includes(keyword))
  );
  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        ref={btnRef}
        onClick={() => {
          updatePos();
          setOpen((v) => !v);
        }}
        className={cn(
          'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors',
          open ? 'text-accent bg-hover' : 'text-muted hover:text-content hover:bg-hover'
        )}
        aria-label="切换壁纸"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-pressed={open}
        title="切换壁纸"
        onTouchEnd={(e) => {
          // 部分安卓/旧内核浏览器里合成 click 会被页面脚本 preventDefault，触达不到 React 合成事件。
          // 这里在 touchend 时同步触发一次 setState，点击事件由 React 合成时再处理一遍也不影响。
          e.preventDefault();
          updatePos();
          setOpen((v) => !v);
        }}
      >
        <ImageIcon />
        <span>壁纸</span>
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={dialogRef}
          role="dialog"
          aria-label="壁纸切换"
          className="flex flex-col rounded-xl border border-line bg-surface p-2.5 shadow-xl animate-fade-in"
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            width: pos.mobile ? 'auto' : pos.width,
            right: pos.mobile ? 8 : 'auto',
            maxWidth: 'calc(100vw - 16px)',
            maxHeight: `calc(100dvh - ${pos.top + 10}px)`,
            zIndex: 1200,
          }}
        >
          <div className="flex items-center justify-between gap-2 px-0.5 pb-2">
            <span className="text-xs font-medium text-content">背景库 · 切换壁纸</span>
            <span className="text-[11px] text-faint truncate max-w-[13rem]">当前：{current.label}</span>
          </div>
          {/* 分组：横向可滑动，避免窄屏挤成两行 */}
          <div className="flex shrink-0 gap-1 overflow-x-auto no-scrollbar pb-2">
            {[...WALLPAPER_GROUPS, '自定义' as const].map((group) => (
              <button
                key={group}
                onClick={() => {
                  setTab(group);
                  setQuery('');
                }}
                className={cn(
                  'chip shrink-0 px-2.5 py-1',
                  tab === group
                    ? 'chip-active'
                    : 'bg-chip text-muted hover:bg-hover hover:text-content'
                )}
              >
                {group === '自定义' ? '自定义背景' : group}
              </button>
            ))}
          </div>
          {tab !== '自定义' && tab !== '纯色' && (
            <div className="flex shrink-0 items-center gap-1.5 pb-2">
              <input
                className="input h-8 flex-1 min-w-0 text-xs"
                placeholder={`搜索${tab}角色，共 ${WALLPAPERS.filter((p) => p.group === tab).length} 款`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  onClick={() => setQuery('')}
                  className="btn-ghost btn-sm shrink-0 h-8 px-2 text-[11px]"
                  title="清空搜索"
                >
                  清空
                </button>
              )}
            </div>
          )}
          {tab === '自定义' ? (
            <CustomPanel current={current} onPick={choose} />
          ) : tab === '纯色' ? (
            <div className="grid grid-cols-5 gap-2 overflow-y-auto p-1">
              {list.map((preset) => {
                const active = current.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    onClick={() => choose(preset)}
                    title={preset.label}
                    aria-label={preset.label}
                    aria-pressed={active}
                    className={cn(
                      'relative aspect-square rounded-full border transition-transform hover:scale-105 wp-thumb-color',
                      active ? 'ring-2 ring-accent ring-offset-2 ring-offset-surface' : 'border-line'
                    )}
                    style={
                      {
                        backgroundColor: preset.value,
                        '--wp-thumb-color': preset.value,
                      } as CSSProperties
                    }
                  >
                    {active && (
                      <span className="absolute inset-0 flex items-center justify-center text-white">
                        <Icon name="check" className="w-4 h-4 drop-shadow" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="min-h-0 max-h-[calc(100dvh-14rem)] overflow-y-auto scrollbar-thin p-1 sm:max-h-[24rem]">
              {list.length === 0 ? (
                <p className="py-6 text-center text-xs text-faint">没有找到匹配的壁纸，换个关键词试试</p>
              ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {list.map((preset) => {
                  const active = current.id === preset.id;
                  return (
                    <button
                      key={preset.id}
                      onClick={() => choose(preset)}
                      aria-pressed={active}
                      className="group text-left"
                    >
                      <span
                        className={cn(
                          'relative block aspect-video w-full overflow-hidden rounded-lg border bg-chip',
                          active ? 'border-accent ring-2 ring-accent/40' : 'border-line'
                        )}
                      >
                        {preset.kind === 'image' ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={preset.value}
                            alt={preset.label}
                            loading="lazy"
                            className="h-full w-full object-cover wp-thumb-drift"
                          />
                        ) : preset.kind === 'animated' ? (
                          <span
                            className="block h-full w-full wp-thumb-flow"
                            style={{ backgroundImage: ANIM_PREVIEW[preset.value] }}
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-faint">
                            <ImageIcon className="w-5 h-5" />
                          </span>
                        )}
                        {active && (
                          <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-on-accent">
                            <Icon name="check" className="w-3 h-3" />
                          </span>
                        )}
                      </span>
                      <span className="mt-1 block truncate text-[11px] text-muted">{preset.label}</span>
                    </button>
                  );
                })}
              </div>
              )}
            </div>
          )}
          <div className="mt-2 shrink-0 border-t border-line pt-2">
            <button
              type="button"
              onClick={() => {
                setTab('自定义');
                setQuery('');
              }}
              className={cn(
                'flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors',
                tab === '自定义'
                  ? 'bg-accent text-on-accent'
                  : 'bg-chip text-content hover:bg-hover'
              )}
              aria-label="自定义壁纸"
            >
              <Icon name="plus" className="w-4 h-4" />
              自定义壁纸
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
/** 自定义壁纸：直接选本地图片 / 拖入 / Ctrl+V 粘贴即可上背景；图片链接只是备选 */
function CustomPanel({
  current,
  onPick,
}: {
  current: WallpaperPreset;
  onPick: (preset: WallpaperPreset) => void;
}) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [showUrl, setShowUrl] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const applyRef = useRef<(file?: File | null) => void>(() => {});
  const applyValue = (value: string) => {
    if (!value) return;
    setError('');
    onPick({ id: 'custom', label: '自定义壁纸', group: '自定义', kind: 'custom', value });
  };
  const useFile = async (file?: File | null) => {
    if (!file) return;
    if (file.type && !file.type.startsWith('image/')) {
      setError('请选择图片文件（JPG / PNG / WebP / GIF）');
      return;
    }
    setBusy(true);
    setError('');
    try {
      applyValue(await compressImage(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : '图片处理失败，换一张试试');
    } finally {
      setBusy(false);
    }
  };
  applyRef.current = useFile;
  // 面板打开期间支持 Ctrl / ⌘ + V 直接粘贴剪贴板里的图片
  useEffect(() => {
    const onPaste = (e: Event) => {
      const ev = e as ClipboardEvent;
      const items = ev.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            applyRef.current(file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    applyRef.current(file);
  };
  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) applyRef.current(file);
    else setError('没有读到图片，试试点击选择本地图片');
  };
  return (
    <div className="space-y-2 overflow-y-auto p-1">
      {/* 用 label 包裹并把透明 file input 直接铺满整个选择区：点击/触摸直接命中原生 input，
          不再依赖 hidden input + JS click()，手机浏览器与微信/QQ 内置浏览器也能直接调起相册/拍照 */}
      <label
        htmlFor="ltrv-custom-bg-file"
        aria-label="选择本地图片作为背景"
        aria-busy={busy}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={cn(
          'relative flex cursor-pointer select-none flex-col items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-dashed px-3 py-6 text-center transition-colors focus-within:ring-2 focus-within:ring-accent/50',
          dragOver ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/60 hover:bg-hover'
        )}
      >
        <input
          ref={fileRef}
          id="ltrv-custom-bg-file"
          type="file"
          accept="image/*"
          aria-label="选择本地图片作为背景"
          className="absolute inset-0 z-10 block h-full w-full cursor-pointer opacity-0"
          onChange={onFile}
          disabled={busy}
        />
        <span className="pointer-events-none flex h-9 w-9 items-center justify-center rounded-full bg-accent/10 text-accent">
          <ImageIcon className="h-5 w-5" />
        </span>
        <span className="pointer-events-none text-sm font-semibold">{busy ? '正在处理图片…' : '点这里选择图片'}</span>
        <span className="pointer-events-none text-[11px] text-faint">
          {'手机直接从相册选图或拍照；电脑也可拖进来 / 按 Ctrl / ⌘ + V 粘贴'}
        </span>
      </label>
      {current.kind === 'custom' && (
        <div className="overflow-hidden rounded-lg border border-line">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={current.value} alt="当前自定义壁纸" className="aspect-video w-full object-cover" />
          <div className="flex items-center justify-between gap-2 px-2 py-1.5">
            <span className="text-[11px] text-muted">正在用作背景，已按屏幕比例铺满</span>
            <button
              className="btn-ghost btn-sm h-7 shrink-0 px-2 text-[11px]"
              onClick={() => onPick(DEFAULT_WALLPAPER)}
            >
              恢复默认
            </button>
          </div>
        </div>
      )}
      <button
        type="button"
        className="w-full text-left text-[11px] text-faint hover:text-content"
        onClick={() => setShowUrl((v) => !v)}
      >
        {showUrl ? '收起图片链接' : '没有本地图片？改用图片链接'}
      </button>
      {showUrl && (
        <div className="flex gap-1.5">
          <input
            className="input h-9 min-w-0 flex-1"
            placeholder="粘贴图片地址 https://…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (/^(https?:)?\/\//.test(url.trim())) applyValue(url.trim());
                else setError('请输入以 http(s):// 开头的图片地址');
              }
            }}
          />
          <button
            className="btn-primary btn-sm shrink-0"
            onClick={() => {
              const value = url.trim();
              if (/^(https?:)?\/\//.test(value)) applyValue(value);
              else setError('请输入以 http(s):// 开头的图片地址');
            }}
          >
            应用
          </button>
        </div>
      )}
      {error && <p className="text-[11px] text-danger" role="alert">{error}</p>}
      <p className="text-[11px] text-faint">
        支持 JPG / PNG / WebP / GIF（HEIC 请先转 JPG）；手机可直接从相册选图或拍照，选好会自动压缩并铺满手机 / 平板 / 电脑全屏，只存在本机浏览器，不会上传到服务器。
      </p>
    </div>
  );
}