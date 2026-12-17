/** 首页浏览时保留右下角三个入口；打开其他页面、分类或功能面板时藏起。下载客户端弹层只藏按钮。 */
export type CornerVisibility = 'show' | 'hide-all' | 'hide-buttons';

/** 电影、剧集、动漫、漫画、搜索、影库等都算离开首页浏览。 */
export function isBrowsingModule(pathname: string, search: string, hash: string): boolean {
  if ((pathname || '/') !== '/') return true;
  const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (q.get('cat') || q.get('s') || q.get('tag')) return true;
  return (hash || '') === '#library';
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
