import { describe, expect, it } from 'vitest';
import { downloadPercent, formatDownloadProgress } from './client-download';

describe('client download progress', () => {
  it('按已下载字节计算百分比，总量未知时返回 0', () => {
    expect(downloadPercent(0, 100)).toBe(0);
    expect(downloadPercent(50, 100)).toBe(50);
    expect(downloadPercent(100, 100)).toBe(100);
    expect(downloadPercent(10, 0)).toBe(0);
  });

  it('进度文案同时给出百分比和体积，方便在浏览器里看', () => {
    expect(formatDownloadProgress(1048576, 2097152)).toBe('50% · 1.0 MB / 2.0 MB');
    expect(formatDownloadProgress(512, 0)).toBe('已下载 0.5 KB');
  });
});
