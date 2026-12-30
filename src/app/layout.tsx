import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import './globals.css';
import './wallpaper.css';
import { Providers } from '@/components/providers';
import { WallpaperLayer } from '@/components/wallpaper';

export const metadata: Metadata = {
  metadataBase: new URL('https://dianying.online'),
  title: {
    default: 'LibreTV - 免费在线视频搜索与观看平台',
    template: '%s - LibreTV',
  },
  description:
    'LibreTV 是一个免费的在线视频搜索平台，无广告、安全，提供来自多个视频源的内容搜索与观看服务，无需注册即可使用。',
  keywords: ['LibreTV', '免费在线视频', '电影', '电视剧', '日漫', '综艺', '在线观看', '视频搜索'],
  manifest: '/manifest.webmanifest',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    locale: 'zh_CN',
    url: 'https://dianying.online/',
    siteName: 'LibreTV',
    title: 'LibreTV - 免费在线视频搜索与观看平台',
    description: '免费在线视频搜索与观看平台：电影、电视剧、综艺、日漫、纪录片等，多源聚合搜索，无广告。',
    images: [{ url: '/wallpapers/anime-hancock.jpg', alt: 'LibreTV' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'LibreTV - 免费在线视频搜索与观看平台',
    description: '免费在线视频搜索与观看平台，多源聚合搜索，无广告。',
    images: ['/wallpapers/anime-hancock.jpg'],
  },
  // 图标与门户站（LibreTV-portal）同一套：同一张 artwork 导出的多尺寸 + 根目录 favicon.ico 兜底。
  // 只声明单张 512 时，抓取端只能拿大图缩放，小尺寸下易糊、看起来「没填满」。
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/icons/icon-96.png', sizes: '96x96', type: 'image/png' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  themeColor: '#f6f7f9',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        {/* 首屏前同步主题，避免亮暗闪烁 */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var t=localStorage.getItem('libretv-theme-v2')||'light';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})()",
          }}
        />
      {/* 首屏前同步壁纸：默认显示星海极光，避免背景先白一下 */}
      <script
        dangerouslySetInnerHTML={{
          __html:
            "(function(){try{var d={kind:'image',value:'/wallpapers/anime-hancock.jpg'};var h=document.documentElement;var r=localStorage.getItem('libretv:wallpaper:v2');var p=null;if(r){p=JSON.parse(r)}else{var l=localStorage.getItem('libretv:wallpaper');if(l){var lp=JSON.parse(l);if(lp&&lp.kind&&lp.kind!=='none'&&lp.id!=='none')p=lp}}if(!p||!p.kind||p.id==='default-cold-night'){p=d}if(p.kind==='none'){return}h.dataset.wp='on';h.dataset.wpKind=p.kind;h.dataset.wpAnim=p.kind==='animated'?p.value:'';if(p.kind==='image'||p.kind==='custom'){h.style.setProperty('--wp-image',\"url('\"+p.value+\"')\")}if(p.kind==='color'){h.style.setProperty('--wp-color',p.value)}}catch(e){}})()",
        }}
      />
      </head>
      <body>
        {/* 全局极光背景层：fixed + 负 z-index，垫在页面底色之上、所有内容之下（见 globals.css） */}
        <div className="aurora-layer" aria-hidden />
        <WallpaperLayer />
        <Providers>{children}</Providers>
        <Script src="/space/game-fullnav.js?v=20261223a" strategy="afterInteractive" />
        <Script src="/space/ui-enhance.js?v=20261225a" strategy="afterInteractive" />
      </body>
    </html>
  );
}
