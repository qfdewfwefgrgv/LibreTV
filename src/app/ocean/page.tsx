'use client';

import { useCallback, useRef, useState } from 'react';
import { Header } from '@/components/header';
import { cn } from '@/lib/utils';

/**
 * 探索海洋：三章静态页嵌入
 * 第一部 海面 = dli/waves（MIT，David Li 的海浪模拟，拖拽改变风向与浪高）
 * 第二部 风暴 = ABYSSAL（MIT，程序化海洋 + 飓风 / 海啸，自动播放电影序列）
 * 第三部 洋流 = earth（MIT，Cameron Beccario，OSCAR 表层洋流 + GFS 风场）
 */
const CHAPTERS = [
  { id: 'waves', label: '第一部 · 海面', src: '/ocean/waves/index.html' },
  { id: 'storm', label: '第二部 · 风暴', src: '/ocean/storm/index.html' },
  { id: 'currents', label: '第三部 · 洋流', src: '/ocean/currents/index.html#current/ocean/surface/currents/orthographic' },
] as const;

type ChapterId = (typeof CHAPTERS)[number]['id'];

const CREDITS: Record<ChapterId, string> = {
  waves: '海浪 · MIT · David Li · 拖动鼠标改变风向，滚轮调整浪高',
  storm: 'ABYSSAL · MIT · 程序化海洋与极端天气 · 左下角是蒲福风级与浪高，右下角可切到 SANDBOX 自己操控',
  currents: 'earth · MIT · Cameron Beccario · 数据：OSCAR 表层洋流、GFS 风场',
};

export default function OceanPage() {
  const [chapterId, setChapterId] = useState<ChapterId>('waves');
  const stageRef = useRef<HTMLDivElement>(null);
  const chapter = CHAPTERS.find((c) => c.id === chapterId) ?? CHAPTERS[0];

  const enterFullscreen = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    void el.requestFullscreen?.();
  }, []);

  return (
    <div className="h-dvh flex flex-col bg-black">
      <Header />

      <div className="flex items-center gap-2 px-4 h-11 border-b shrink-0 bg-surface">
        <span className="text-sm font-medium text-content shrink-0">探索海洋</span>

        <div className="flex items-center gap-1 ml-1 overflow-x-auto">
          {CHAPTERS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setChapterId(c.id)}
              className={cn(
                'px-2.5 py-1 rounded-md text-sm transition-colors whitespace-nowrap',
                c.id === chapterId ? 'text-content bg-hover' : 'text-muted hover:text-content'
              )}
            >
              {c.label}
            </button>
          ))}
        </div>

        <span className="hidden lg:block text-xs text-muted truncate">{CREDITS[chapterId]}</span>

        <div className="ml-auto flex items-center gap-1">
          <a
            href={chapter.src}
            target="_blank"
            rel="noreferrer"
            className="px-2.5 py-1 rounded-md text-sm text-muted hover:text-content transition-colors"
          >
            新标签页打开
          </a>
          <button
            type="button"
            onClick={enterFullscreen}
            className="px-2.5 py-1 rounded-md text-sm text-muted hover:text-content transition-colors"
          >
            全屏
          </button>
        </div>
      </div>

      <div ref={stageRef} className="flex-1 min-h-0 bg-black">
        <iframe
          key={chapter.id}
          src={chapter.src}
          title={chapter.label}
          className="w-full h-full border-0 block"
          allow="fullscreen"
        />
      </div>
    </div>
  );
}
