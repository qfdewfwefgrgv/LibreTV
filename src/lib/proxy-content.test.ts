import { describe, expect, it } from 'vitest';
import { isUnsafeProxyContentType, looksLikeActiveContent } from './proxy-content';

describe('isUnsafeProxyContentType', () => {
  it('拦截会在本站源执行的 HTML / SVG / 脚本', () => {
    expect(isUnsafeProxyContentType('text/html; charset=utf-8')).toBe(true);
    expect(isUnsafeProxyContentType('application/xhtml+xml')).toBe(true);
    expect(isUnsafeProxyContentType('image/svg+xml')).toBe(true);
    expect(isUnsafeProxyContentType('text/javascript')).toBe(true);
  });

  it('放行播放需要的媒体类型', () => {
    expect(isUnsafeProxyContentType('application/vnd.apple.mpegurl')).toBe(false);
    expect(isUnsafeProxyContentType('video/mp4')).toBe(false);
    expect(isUnsafeProxyContentType('video/mp2t')).toBe(false);
    expect(isUnsafeProxyContentType('image/jpeg')).toBe(false);
  });
});

describe('looksLikeActiveContent', () => {
  it('即使上游没给 HTML 类型，正文像网页或脚本也要拦', () => {
    expect(looksLikeActiveContent('<!doctype html><script>alert(1)</script>')).toBe(true);
    expect(looksLikeActiveContent('<html><body>hi</body></html>')).toBe(true);
    expect(looksLikeActiveContent('<svg onload=alert(1)>')).toBe(true);
  });

  it('不误杀播放列表和普通分片开头', () => {
    expect(looksLikeActiveContent('#EXTM3U\n#EXTINF:1,\nseg.ts')).toBe(false);
    expect(looksLikeActiveContent('....ftypisom')).toBe(false);
  });
});
