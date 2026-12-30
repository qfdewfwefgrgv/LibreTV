import { describe, expect, it } from 'vitest';
import { DEFAULT_DOWNLOAD_SETTINGS, normalizeDownloadSettings } from './download-settings';

describe('download settings', () => {
  it('默认把下载好的影片存进当前用户的片库，方便本地观看', () => {
    expect(DEFAULT_DOWNLOAD_SETTINGS.libraryMirror).toBe(true);
    expect(normalizeDownloadSettings(undefined).libraryMirror).toBe(true);
    expect(normalizeDownloadSettings({}).libraryMirror).toBe(true);
  });

  it('用户明确关掉片库镜像时保持关闭', () => {
    expect(normalizeDownloadSettings({ libraryMirror: false }).libraryMirror).toBe(false);
  });
});
