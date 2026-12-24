import { describe, expect, it } from 'vitest';
import { detectInstalledClient } from './client-detect';

describe('detectInstalledClient', () => {
  it('识别带版本号的 LibreTV 客户端', () => {
    expect(detectInstalledClient({ ua: 'Mozilla/5.0 LibreTV/0.1.0' })).toBe(true);
  });

  it('识别旧版 App 注入的 Tauri 或桥接标记', () => {
    expect(detectInstalledClient({ ua: 'Mozilla/5.0 (Windows NT 10.0)', hasTauri: true })).toBe(true);
    expect(detectInstalledClient({ ua: 'Mozilla/5.0 (Linux; Android 13)', hasBridge: true })).toBe(true);
  });

  it('普通浏览器不算已安装客户端', () => {
    expect(detectInstalledClient({ ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0' })).toBe(false);
  });
});
