import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { decryptSegment } from '@/lib/m3u8-downloader';
import { parseM3u8Playlist } from '@/lib/m3u8-parse';
import { StreamingTransmuxer } from '@/lib/mp4-transmuxer';
import { isProxiedUri, PROXY_BASE } from '@/lib/m3u8';

export const runtime = 'nodejs';

/**
 * GET /api/download?src=<m3u8>&title=<标题>&format=mp4|ts
 *
 * 服务端原生下载：在服务器完成「拉取分片 → AES 解密 → 转封装」，
 * 以 attachment 流式输出给浏览器——由浏览器自带下载器接管保存。
 * 相比客户端下载队列，不依赖 Cache Storage / File System Access，
 * 手机浏览器、APP 内嵌 WebView 均可直接保存（用户请求的核心场景）。
 *
 * 需登录（guardRequest：兼容 Cookie 与 Bearer）。
 */

/** 批大小：每批并发拉取 N 个分片，按序写出，内存占用有界 */
const BATCH_SIZE = 8;
const SEGMENT_TIMEOUT_MS = 30_000;

function contentTypeOf(format: 'mp4' | 'ts'): string {
  return format === 'mp4' ? 'video/mp4' : 'video/mp2t';
}

/** Content-Disposition 文件名：ASCII 回退 + RFC 5987 UTF-8 扩展 */
function contentDisposition(title: string, format: 'mp4' | 'ts'): string {
  const safe = title
    .replace(/[\\/:*?"<>|\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || 'video';
  const ext = format === 'mp4' ? 'mp4' : 'ts';
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_').trim() || 'video';
  return `attachment; filename="${ascii}.${ext}"; filename*=UTF-8''${encodeURIComponent(`${safe}.${ext}`)}`;
}

export async function GET(req: Request) {
  const denied = guardRequest(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const rawSrc = url.searchParams.get('src')?.trim();
  const title = (url.searchParams.get('title') || '视频').slice(0, 80);
  const format: 'mp4' | 'ts' = url.searchParams.get('format') === 'ts' ? 'ts' : 'mp4';
  if (!rawSrc) {
    return NextResponse.json({ error: '缺少 src 参数' }, { status: 400 });
  }

  // 播放页可能传来本站根相对的代理地址（/api/proxy?url=…），服务端 fetch 需要绝对地址
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'http';
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host');
  const origin = host ? `${proto}://${host}` : '';
  const src = /^https?:\/\//i.test(rawSrc) ? rawSrc : origin ? new URL(rawSrc, origin).href : rawSrc;

  let parsed;
  try {
    // 统一走本站代理拉取 m3u8：代理会把分片 / 密钥地址一并重写为同源地址，
    // 规避源站跨域 / 防盗链 / 混合内容；已是代理形式则原样使用
    const playlistUrl = isProxiedUri(src) ? src : `${PROXY_BASE}${encodeURIComponent(src)}`;
    parsed = await parseM3u8Playlist(playlistUrl, 0, undefined, { stripLeadAd: true });
  } catch (err) {
    // 代理解析失败时回退直连一次（个别源站拒绝服务器 UA / 同 IP 中转）
    try {
      parsed = await parseM3u8Playlist(src, 0, undefined, { stripLeadAd: true });
    } catch {
      const reason = err instanceof Error ? err.message : '未知错误';
      return NextResponse.json({ error: `播放列表解析失败：${reason}` }, { status: 502 });
    }
  }
  if (parsed.byterange) {
    return NextResponse.json({ error: '该集使用 BYTERANGE 分片，暂不支持下载' }, { status: 400 });
  }

  // AES key 预取（解密失败直接报错，不进入流）
  let aesKey: ArrayBuffer | undefined;
  if (parsed.aesConf) {
    try {
      const keyUrl = /^https?:\/\//i.test(parsed.aesConf.uri)
        ? parsed.aesConf.uri
        : origin
          ? new URL(parsed.aesConf.uri, origin).href
          : parsed.aesConf.uri;
      const res = await fetch(keyUrl, { signal: AbortSignal.timeout(SEGMENT_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      aesKey = await res.arrayBuffer();
    } catch (err) {
      const reason = err instanceof Error ? err.message : '未知错误';
      return NextResponse.json({ error: `解密密钥加载失败：${reason}` }, { status: 502 });
    }
  }

  const total = parsed.segments.length;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const safeEnqueue = (chunk: Uint8Array) => {
        if (!closed) controller.enqueue(chunk);
      };
      const safeClose = () => {
        if (!closed) {
          closed = true;
          controller.close();
        }
      };

      try {
        const transmuxer =
          format === 'mp4' ? new StreamingTransmuxer({ write: async (d) => { safeEnqueue(d); } }, { durationSeconds: parsed.totalDuration }) : undefined;

        for (let start = 0; start < total; start += BATCH_SIZE) {
          if (req.signal.aborted) {
            safeClose();
            return;
          }
          const end = Math.min(start + BATCH_SIZE, total);
          // 批内并发拉取，按序写出
          const batch = await Promise.all(
            Array.from({ length: end - start }, (_, k) => {
              const index = start + k;
              const seg = parsed.segments[index];
              return fetchSegmentBuffer(seg.url).then(async (buf) => {
                if (!aesKey || !parsed.aesConf) return buf;
                return decryptSegment(buf, aesKey, parsed.aesConf.iv, parsed.mediaSequence, index);
              });
            })
          );
          for (const buf of batch) {
            const data = new Uint8Array(buf);
            if (transmuxer) await transmuxer.pushAndTransmux(data);
            else safeEnqueue(data);
          }
        }
        if (transmuxer) await transmuxer.finish();
        safeClose();
      } catch (err) {
        if (!closed) {
          closed = true;
          controller.error(err instanceof Error ? err : new Error(String(err)));
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': contentTypeOf(format),
      'Content-Disposition': contentDisposition(title, format),
      'Cache-Control': 'no-store',
      'X-Download-Total-Segments': String(total),
    },
  });
}

/** 单分片拉取（30s 超时，3 次退避重试） */
async function fetchSegmentBuffer(url: string): Promise<ArrayBuffer> {
  let lastErr: unknown;
  for (let retry = 0; retry < 3; retry++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(SEGMENT_TIMEOUT_MS),
        headers: { Accept: '*/*' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.arrayBuffer();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 800 * (retry + 1)));
    }
  }
  throw new Error(`分片下载失败：${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}
