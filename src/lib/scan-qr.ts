/** 截屏识别只接受本站扫码登录地址，避免扫到别的链接后乱跳。 */
export function allowedScanTarget(raw: string, origin: string): string {
  try {
    const target = new URL(raw);
    const site = new URL(origin);
    const allowedHosts = new Set([site.hostname.replace(/^www\./, ''), `www.${site.hostname.replace(/^www\./, '')}`]);
    if (!allowedHosts.has(target.hostname)) return '';
    if (target.pathname !== '/login/qq-scan' && target.pathname !== '/login/scan') return '';
    if (!target.searchParams.get('ticket')) return '';
    return `${site.origin}${target.pathname}?ticket=${encodeURIComponent(target.searchParams.get('ticket') || '')}`;
  } catch {
    return '';
  }
}

export async function decodeQrFromFile(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const detectorCtor = (globalThis as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (source: ImageBitmap) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
    if (detectorCtor) {
      const detector = new detectorCtor({ formats: ['qr_code'] });
      const codes = await detector.detect(bitmap);
      if (codes[0]?.rawValue) return codes[0].rawValue;
    }
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(bitmap, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const jsQR = (await import('jsqr')).default;
    return jsQR(image.data, image.width, image.height)?.data || '';
  } finally {
    bitmap.close();
  }
}
