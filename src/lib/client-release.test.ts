import { describe, expect, it } from 'vitest';
import {
  CLIENT_LATEST_VERSION,
  clientNeedsUpdate,
  compareVersions,
  isAllowedClientFile,
  isLibreTVClient,
  preferredClientPackage,
  readClientVersion,
  supportsNativeClientUpdater,
} from './client-release';

describe('client release', () => {
  it('从客户端 UA 读出版本号', () => {
    expect(
      readClientVersion(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36 LibreTV/0.1.1'
      )
    ).toBe('0.1.1');
    expect(readClientVersion('Mozilla/5.0 (iPhone)')).toBeNull();
  });

  it('比较版本号', () => {
    expect(compareVersions('0.1.1', '0.1.3')).toBeLessThan(0);
    expect(compareVersions('0.1.3', '0.1.3')).toBe(0);
    expect(compareVersions('0.2.0', '0.1.9')).toBeGreaterThan(0);
  });

  it('已安装的旧客户端需要更新，普通浏览器不提示', () => {
    expect(isLibreTVClient('Mozilla/5.0 LibreTV/0.1.0')).toBe(true);
    expect(clientNeedsUpdate({ ua: 'Mozilla/5.0 LibreTV/0.1.2', inClient: true })).toBe(true);
    expect(clientNeedsUpdate({ ua: 'Mozilla/5.0 LibreTV/0.1.3', inClient: true })).toBe(false);
    expect(clientNeedsUpdate({ ua: 'Mozilla/5.0 (Windows NT 10.0)', inClient: false })).toBe(false);
    expect(clientNeedsUpdate({ ua: 'Mozilla/5.0 (Linux; Android 13; wv)', inClient: true })).toBe(true);
    expect(CLIENT_LATEST_VERSION).toBe('0.1.3');
  });

  it('0.1.3 及以上支持原生应用内直装，旧版不误判', () => {
    expect(supportsNativeClientUpdater('Mozilla/5.0 LibreTV/0.1.2')).toBe(false);
    expect(supportsNativeClientUpdater('Mozilla/5.0 LibreTV/0.1.3')).toBe(true);
    expect(supportsNativeClientUpdater('Mozilla/5.0 LibreTV/0.2.0')).toBe(true);
    expect(supportsNativeClientUpdater('Mozilla/5.0 Chrome/120')).toBe(false);
  });

  it('旧版客户端即使 UA 没有版本号，只要在 App 内也要提示更新', () => {
    expect(
      clientNeedsUpdate({
        ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
        inClient: true,
      })
    ).toBe(true);
  });

  it('按平台挑选默认安装包，并拒绝路径穿越文件名', () => {
    expect(preferredClientPackage('Mozilla/5.0 (Linux; Android 14) LibreTV/0.1.0')).toBe('android-apk');
    expect(preferredClientPackage('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows-exe');
    expect(isAllowedClientFile('LibreTV_0.1.3_x64-setup.exe')).toBe(true);
    expect(isAllowedClientFile('LibreTV_0.1.3_arm64.apk')).toBe(true);
    expect(isAllowedClientFile('../.env')).toBe(false);
    expect(isAllowedClientFile('LibreTV_0.1.3_x64-setup.exe.exe')).toBe(false);
  });
});
