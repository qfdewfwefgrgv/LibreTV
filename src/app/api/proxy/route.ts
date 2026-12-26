import { NextResponse } from 'next/server';
import { handleProxyRequest } from '@/lib/proxy-handlers';
import { guardRequest, jsonError } from '@/lib/api-guard';
import { guardAntiHotlink } from '@/lib/anti-hotlink';
import { sessionIdentityFromRequest } from '@/lib/auth';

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
  const hotlinkDenied = guardAntiHotlink(req);
  if (hotlinkDenied) return hotlinkDenied;

  const sp = new URL(req.url).searchParams;
  const targetUrl = sp.get('url');
  if (!targetUrl) return new NextResponse('缺少 url 参数', { status: 400 });
  const asDownload = sp.get('dl');
  // 直链下载（?dl=1）需要登录：整片下载吃服务器出口带宽，且站点对外声明
  // 不向未登录用户提供文件获取。播放（不带 dl）仍保持免登录，不影响观看。
  if (asDownload) {
    const denied = guardRequest(req);
    if (denied) return denied;
    const identity = sessionIdentityFromRequest(req);
    if (identity?.role === 'guest') {
      return jsonError('访客身份不支持下载，请登录个人账号', 403);
    }
  }
  return handleProxyRequest(
    req,
    targetUrl,
    asDownload ? { attachment: attachmentName(sp, targetUrl) } : undefined,
  );
}
