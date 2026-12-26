/**
 * 当站点通过非配置主域（例如 www.dianying.online）打开时，
 * 引导回到阿里云本机号码认证绑定的 HTTPS 主域首页并附带 auth=carrier 标记，
 * 避免跳往 /login 中转页造成循环或滞留。
 */
export function buildCarrierOriginUrl(
  carrierOrigin: string | undefined,
  currentOrigin: string | undefined
): string | null {
  if (!carrierOrigin || !currentOrigin) return null;
  try {
    const target = new URL(carrierOrigin);
    if (target.protocol !== 'https:' || target.origin !== carrierOrigin) return null;
    if (currentOrigin === target.origin) return null;
    return `${target.origin}/?auth=carrier`;
  } catch {
    return null;
  }
}
