'use client';

import { Header } from '@/components/header';
import { SiteFooter } from '@/components/site-footer';

const SITES = [
  { name: '动漫屋', url: 'https://www.dm5.com', note: '老牌免费漫画站，更新快', tag: '免费' },
  { name: '极速漫画', url: 'https://www.1kkk.com', note: '免费全集，打开速度快', tag: '免费' },
  { name: '快看漫画', url: 'https://www.kuaikanmanhua.com', note: '国漫原创为主，部分免费', tag: '官方' },
  { name: '哔哩哔哩漫画', url: 'https://manga.bilibili.com', note: '正版日漫，部分免费', tag: '官方' },
  { name: '咚漫', url: 'https://www.dongmanmanhua.cn', note: '韩国漫画正版，部分免费', tag: '官方' },
  { name: '腾讯动漫', url: 'https://ac.qq.com', note: '正版连载', tag: '官方' },
];

/** 漫画模块：按屏幕宽度排成一列、两列或三列，点卡片去对应站点。 */
export default function ComicPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main data-comic-catalog className="flex-1 w-full max-w-6xl mx-auto px-4 py-6 sm:py-10">
        <h1 className="text-2xl sm:text-3xl font-bold text-content">漫画</h1>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          这些站点可以在浏览器里直接打开。手机上一列，平板两列，电脑三列。
        </p>
        <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SITES.map((site) => (
            <li key={site.url}>
              <a
                href={site.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-full flex-col rounded-2xl border border-line bg-surface/80 p-4 transition-colors hover:border-accent/50"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-base font-semibold text-content">{site.name}</span>
                  <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] text-accent">{site.tag}</span>
                </span>
                <span className="mt-2 text-sm leading-relaxed text-muted">{site.note}</span>
                <span className="mt-3 text-xs text-accent">{site.url.replace('https://', '')}</span>
              </a>
            </li>
          ))}
        </ul>
      </main>
      <SiteFooter />
    </div>
  );
}
