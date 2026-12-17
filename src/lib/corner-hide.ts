/** 首页浏览时保留右下角三个入口；打开其他独立页面或功能面板时藏起。下载客户端弹层只藏按钮。 */
export type CornerVisibility = 'show' | 'hide-all' | 'hide-buttons';

/**
 * 只有真正离开首页（/live、/game、/comic、/watch 等）才算模块页。
 * 首页里的搜索、分类、标签、影库 hash 仍属于浏览首页，PC 端三个按钮要保留，
 * 否则用户一点分类或搜索就看不到按钮，误以为按钮丢了。
 */
export function isBrowsingModule(pathname: string, _search?: string, _hash?: string): boolean {
  return (pathname || '/') !== '/';
}

export function cornerVisibility(
  pathname: string,
  search: string,
  hash: string,
  explicitCount: number,
  foreignDialog: boolean,
  downloadPanel: boolean
): CornerVisibility {
  if (isBrowsingModule(pathname, search, hash)) return 'hide-all';
  if (explicitCount > 0 || foreignDialog) return 'hide-all';
  if (downloadPanel) return 'hide-buttons';
  return 'show';
}
