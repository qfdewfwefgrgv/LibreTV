import { describe, expect, it } from 'vitest';
import { isUnsafeProxyContentType } from './proxy-content';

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
