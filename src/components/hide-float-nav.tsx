'use client';

import { usePathname } from 'next/navigation';

/**
 * 站点右下角那三个悬浮按钮（GitHub 热榜 / 电影 / 下载客户端）只在首页保留。
 * 进入任何其它模块（观影 / 直播 / 游戏 / 音乐 / 短视频 / 漫画 / AI / 江湖 / 设置等）都隐藏，
 * 避免盖住播放器、棋盘、弹窗和移动端导航，也避免与桌宠堆叠。
 *
 * 这三个按钮不是本站组件渲染的，是外层注入的固定定位元素，
 * 所以只能用 CSS 按 id 压掉；用 <style> 而不是改 DOM，注入脚本无论何时添加都能生效。
 */
export function HideFloatNav() {
  const pathname = usePathname() || '/';
  // 首页是 '/'；其余任何路径（含 /watch、/game、/ai 等）一律隐藏
  const isHome = pathname === '/';
  if (isHome) return null;
  return <style>{'#ltrv-gh,#ltrv-home,#ltrv-dl{display:none!important}'}</style>;
}
