import { NextResponse } from 'next/server';
import { handleProxyRequest } from '@/lib/proxy-handlers';

export const runtime = 'nodejs';

/**
 * 查询串形式的通用代理：/api/proxy?url=<encodeURIComponent(target)>。
 * 查询串不参与网关路径归一化（EdgeOne 等会把路径里的 %2F 解码成 /），
 * 全平台行为一致；旧路径形式 /api/proxy/<encoded> 仍由 [url] 路由兼容。
 *
 * 追加 ?dl=1 时响应带 Content-Disposition: attachment，由浏览器原生接管下载——
 * 这是手机端下整集唯一可靠的路径（前端 blob 方案要把整片塞进页面内存，
 * iOS Safari 又不认 <a download>）。可选 &name=<文件名> 指定保存名。
 */
function attachmentName(sp: URLSearchParams, target: string): string {
  const given = (sp.get('name') || '').trim();
  if (given) return given.slice(0, 180);
  try {
    const seg = decodeURIComponent(
      new URL(target).pathname.split('/').filter(Boolean).pop() || '',
    );
    if (seg && /\.[a-z0-9]{2,5}$/i.test(seg)) return seg.slice(0, 180);
  } catch {
    /* 目标地址不合法时用默认名 */
  }
  return 'video.mp4';
}

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const targetUrl = sp.get('url');
  if (!targetUrl) return new NextResponse('缺少 url 参数', { status: 400 });
  const asDownload = sp.get('dl');
  return handleProxyRequest(
    req,
    targetUrl,
    asDownload ? { attachment: attachmentName(sp, targetUrl) } : undefined,
  );
}
