/** 代理如果把 HTML / SVG / 脚本按原类型吐回本站源，就会变成 XSS。播放只需要媒体类型。 */
export function isUnsafeProxyContentType(contentType: string): boolean {
  const type = contentType.split(';')[0]?.trim().toLowerCase() || '';
  return (
    type === 'text/html' ||
    type === 'application/xhtml+xml' ||
    type === 'image/svg+xml' ||
    type === 'text/javascript' ||
    type === 'application/javascript' ||
    type === 'application/ecmascript' ||
    type === 'text/ecmascript'
  );
}
