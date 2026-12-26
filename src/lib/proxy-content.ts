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

/** 上游没给可靠类型时，按正文开头判断是不是网页/脚本。 */
export function looksLikeActiveContent(sample: string): boolean {
  const text = sample.trimStart().slice(0, 256).toLowerCase();
  return (
    text.startsWith('<!doctype html') ||
    text.startsWith('<html') ||
    text.startsWith('<head') ||
    text.startsWith('<body') ||
    text.startsWith('<script') ||
    text.startsWith('<svg') ||
    text.includes('<script')
  );
}

export function shouldSniffProxyBody(contentType: string): boolean {
  const type = contentType.split(';')[0]?.trim().toLowerCase() || '';
  return !type || type === 'application/octet-stream' || type === 'text/plain' || type === 'binary/octet-stream';
}
