export const CLIENT_LATEST_VERSION = '0.1.5';

export const CLIENT_PACKAGES = [
  {
    id: 'windows-exe',
    platform: 'windows',
    filename: 'LibreTV_0.1.5_x64-setup.exe',
    label: 'Windows 安装程序',
    hint: '推荐，双击即可覆盖安装',
  },
  {
    id: 'windows-msi',
    platform: 'windows',
    filename: 'LibreTV_0.1.5_x64_en-US.msi',
    label: 'Windows MSI',
    hint: '适合需要 MSI 的电脑',
  },
  {
    id: 'android-apk',
    platform: 'android',
    filename: 'LibreTV_0.1.5_arm64.apk',
    label: 'Android 安装包',
    hint: '适用于 64 位安卓手机',
  },
] as const;

export type ClientPackageId = (typeof CLIENT_PACKAGES)[number]['id'];

const ALLOWED_FILES = new Set<string>(CLIENT_PACKAGES.map((item) => item.filename));

export function isAllowedClientFile(name: string): boolean {
  return ALLOWED_FILES.has(name);
}

export function readClientVersion(ua: string): string | null {
  const match = /LibreTV\/(\d+(?:\.\d+){1,3})/i.exec(ua || '');
  return match ? match[1] : null;
}

export function isLibreTVClient(ua: string, inClient = false): boolean {
  return inClient || /LibreTV\/\d/i.test(ua || '');
}

export function compareVersions(left: string, right: string): number {
  const a = left.split('.').map((part) => Number(part) || 0);
  const b = right.split('.').map((part) => Number(part) || 0);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function clientNeedsUpdate(input: { ua: string; inClient: boolean; latest?: string }): boolean {
  if (!isLibreTVClient(input.ua, input.inClient)) return false;
  const current = readClientVersion(input.ua);
  if (!current) return true;
  return compareVersions(current, input.latest || CLIENT_LATEST_VERSION) < 0;
}

/** 0.1.3 起客户端内置原生下载校验并直接拉起系统安装（无需跳去浏览器二次下载） */
export function supportsNativeClientUpdater(ua: string): boolean {
  const current = readClientVersion(ua);
  if (!current) return false;
  return compareVersions(current, '0.1.3') >= 0;
}

export function preferredClientPackage(ua: string): ClientPackageId {
  return /Android/i.test(ua || '') ? 'android-apk' : 'windows-exe';
}
