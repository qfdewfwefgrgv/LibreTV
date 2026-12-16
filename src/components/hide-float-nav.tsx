'use client';

import { usePathname } from 'next/navigation';

/**
 * 观影（/watch）、看电视（/live、/platform-live）、游戏（/game）时，
 * 隐藏站点右下角那三个悬浮按钮（GitHub 热榜 / 电影 / 下载客户端）——它们会盖住播放器和棋盘。
 * 首页、搜索结果等浏览态页面保持原样。
 *
 * 这三个按钮不是本站组件渲染的，是站点外层注入的固定定位元素，
 * 所以只能用 CSS 按 id 压掉；用 <style> 而不是改 DOM，注入脚本无论何时添加都能生效。
 */
const HIDE_PREFIXES = ['/watch', '/live', '/platform-live', '/game'];

export function HideFloatNav() {
  const pathname = usePathname() || '';
  const hide = HIDE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!hide) return null;
  return <style>{'#ltrv-gh,#ltrv-home,#ltrv-dl{display:none!important}'}</style>;
}
