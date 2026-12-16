/** 首页浏览时保留右下角三个入口；打开其他页面或功能面板时藏起。 */
export function cornerShouldHide(pathname: string, explicitCount: number, foreignDialog: boolean): boolean {
  if ((pathname || '/') !== '/') return true;
  if (explicitCount > 0) return true;
  return foreignDialog;
}
