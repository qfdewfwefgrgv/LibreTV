/**
 * 分片级「实测吞吐 + 预估体积」，给换源面板用。
 *
 * 为什么不能只看详情接口耗时：免费采集源普遍按连接/IP 限速，接口 200ms 返回、
 * 拉流只有 100KB/s 的源非常常见；而同一部片不同源的码率差好几倍（3000k vs
 * 800k），3.3GB 与 1.1GB 的等待时间完全不同。所以这里用 Range 真实拉几十
 * KB 得到可比吞吐，再用 Content-Range 的总长度推算整集体积。
 *
 * 前提（已对线上源站验证）：上游返回 `Access-Control-Allow-Origin: *`，
 * `Access-Control-Allow-Headers` 含 `Range`，`Access-Control-Expose-Headers`
 * 含 `Content-Range`，因此浏览器可直连做带 Range 的 GET——这很关键，走
 * /api/proxy 中转会被服务器出口带宽（约 3Mbps）卡住，直连能跑到 ~8Mbps。
 * 直连失败（防盗链/无 CORS/混合内容）时才退回代理形态，此时测得的是「中转
 * 路径」的速度，仍然可用于横向比较。
 */

import { isProxiedUri, makeAbsolute, PROXY_BASE } from './m3u8';

export interface StreamProbeResult {
  ok: boolean;
  /** 实测并行吞吐，KB/s；0 = 没测出来 */
  kbps: number;
  /** 该集预估体积，MB；0 = 源站不给 Content-Range */
  sizeMB: number;
  /** 分片总数 */
  segCount: number;
  error?: string;
}

/** 每片只取 256KB：够算吞吐，又不必为了测速先下几十 MB */
const SAMPLE_BYTES = 262_144;
/** 间隔取 3 片：首片常命中 CDN 冷路径，取中间更有代表性 */
const SAMPLE_SEGMENTS = 3;
/** 整次探测的时间预算，超时就按已拿到的数据出结果，不拖住换源面板 */
const BUDGET_MS = 9000;

/** 拉播放列表：直连优先，失败退回 /api/proxy（与 m3u8-downloader 的分流一致） */
async function loadPlaylist(
  url: string,
  signal: AbortSignal
): Promise<{ text: string; from: string }> {
  const order = isProxiedUri(url) ? [url] : [url, `${PROXY_BASE}${encodeURIComponent(url)}`];
  let lastErr = 'unreachable';
  for (const cand of order) {
    try {
      const res = await fetch(cand, {
        signal,
        credentials: isProxiedUri(cand) ? 'same-origin' : 'omit',
        headers: { Accept: '*/*' },
      });
      if (!res.ok) {
        lastErr = `HTTP ${res.status}`;
        res.body?.cancel().catch(() => {});
        continue;
      }
      const type = res.headers.get('content-type') ?? '';
      if (/^(?:video\/|text\/html|application\/json)/i.test(type) && !/mpegurl/i.test(type)) {
        void res.body?.cancel().catch(() => {});
        throw new Error('响应不是播放列表');
      }
      const text = await res.text();
      if (!text.trimStart().startsWith('#EXTM3U')) throw new Error('响应不是播放列表');
      return { text, from: res.url || cand };
    } catch (err) {
      if (signal.aborted) throw err;
      lastErr = err instanceof Error ? err.message : 'fetch 失败';
    }
  }
  throw new Error(`播放列表拉取失败：${lastErr}`);
}

/**
 * 解析出真正的媒体播放列表分片地址。master（只有 #EXT-X-STREAM-INF）会跟进
 * 第一个变体再取一次，最多两层，避免在异常内容上打转。
 */
async function resolveSegmentUrls(url: string, signal: AbortSignal): Promise<string[]> {
  let current = url;
  for (let hop = 0; hop <= 2; hop += 1) {
    const { text, from } = await loadPlaylist(current, signal);
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    const refs = lines.filter((l) => !l.startsWith('#'));
    const isMaster = lines.some((l) => l.startsWith('#EXT-X-STREAM-INF'));
    if (!isMaster) {
      // 分片行可能是纯文件名（相对本目录），也可能已是绝对/代理地址
      const base = from.slice(0, from.lastIndexOf('/') + 1);
      return refs.map((r) => makeAbsolute(r, base));
    }
    if (!refs.length) throw new Error('master 播放列表没有可用变体');
    current = makeAbsolute(refs[0], from);
  }
  throw new Error('播放列表层级过深');
}

/** 用 Range: bytes=0-0 换取 Content-Range 里的总长度，不真的把分片下下来 */
async function segmentTotalBytes(segUrl: string, signal: AbortSignal): Promise<number> {
  const res = await fetch(segUrl, {
    signal,
    credentials: isProxiedUri(segUrl) ? 'same-origin' : 'omit',
    headers: { Range: 'bytes=0-0' },
  });
  try {
    const cr = res.headers.get('content-range') || '';
    const m = /\/(\d+)\s*$/.exec(cr);
    if (m) return Number(m[1]);
    const cl = Number(res.headers.get('content-length') || '0');
    return Number.isFinite(cl) && cl > 0 ? cl : 0;
  } finally {
    // 只要头部：立即丢弃响应体，否则测速本身就会吃掉整片流量
    res.body?.cancel().catch(() => {});
  }
}

/** 取前 SAMPLE_BYTES 字节，返回 [字节数, 耗时ms] */
async function sampleThroughput(
  segUrl: string,
  signal: AbortSignal
): Promise<{ bytes: number; ms: number }> {
  const start = Date.now();
  const res = await fetch(segUrl, {
    signal,
    credentials: isProxiedUri(segUrl) ? 'same-origin' : 'omit',
    headers: { Range: `bytes=0-${SAMPLE_BYTES - 1}` },
  });
  if (!res.ok || /^(?:text\/html|application\/json)/i.test(res.headers.get('content-type') ?? '')) {
    void res.body?.cancel().catch(() => {});
    throw new Error(`没有收到视频数据（HTTP ${res.status}）`);
  }
  const reader = res.body?.getReader();
  let bytes = 0;
  if (reader) {
    try {
      while (bytes < SAMPLE_BYTES) {
        const part = await reader.read();
        if (part.done) break;
        bytes += Math.min(part.value.byteLength, SAMPLE_BYTES - bytes);
      }
    } finally {
      void reader.cancel().catch(() => {});
    }
  }
  return { bytes, ms: Math.max(Date.now() - start, 1) };
}

/** 均匀取 SAMPLE_SEGMENTS 个分片下标（避开首片与末片） */
function pickIndices(count: number): number[] {
  const want = Math.min(SAMPLE_SEGMENTS, count);
  const out: number[] = [];
  for (let i = 0; i < want; i += 1) {
    const idx = Math.floor(((i + 1) * count) / (want + 1));
    out.push(Math.min(Math.max(idx, 0), count - 1));
  }
  return [...new Set(out)];
}

/**
 * 实测某一集地址的下载吞吐与体积。任何失败都只返回 ok:false，不抛——
 * 换源面板要能容忍某个源彻底连不上，把它排到最后而不是整面板报错。
 */
export async function probeStream(
  url: string,
  opts: { signal?: AbortSignal; budgetMs?: number } = {}
): Promise<StreamProbeResult> {
  const fail = (error: string): StreamProbeResult => ({
    ok: false,
    kbps: 0,
    sizeMB: 0,
    segCount: 0,
    error,
  });
  if (!url) return fail('空地址');

  const ac = new AbortController();
  const onOuterAbort = () => ac.abort();
  if (opts.signal) {
    if (opts.signal.aborted) return fail('已取消');
    opts.signal.addEventListener('abort', onOuterAbort, { once: true });
  }
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort();
  }, opts.budgetMs ?? BUDGET_MS);

  try {
    const isFile = /\.(mp4|m4v|webm|mov|mkv)(?:[?#]|$)/i.test(url);
    const segs = isFile ? [url] : await resolveSegmentUrls(url, ac.signal);
    if (!segs.length) return fail('没有分片');
    const picks = pickIndices(segs.length).map((i) => segs[i]);

    // 头部与流量样本并发跑：探测本身的往返次数直接决定换源面板的等待时间
    const sizeJobs = picks.map((u) =>
      segmentTotalBytes(u, ac.signal).catch(() => 0)
    );
    const rateJobs = picks.map((u) =>
      sampleThroughput(u, ac.signal).catch(() => ({ bytes: 0, ms: 0 }))
    );
    const [sizes, rates] = await Promise.all([
      Promise.all(sizeJobs),
      Promise.all(rateJobs),
    ]);

    const bytes = rates.reduce((a, r) => a + r.bytes, 0);
    if (bytes <= 0) return fail(timedOut ? '测速超时' : '源站不回数据');

    // 并行取样的总字节 / 最慢一路的墙钟时间 ≈ 实际并行吞吐
    const wallMs = Math.max(...rates.map((r) => r.ms), 1);
    const kbps = Math.round((bytes / 1024 / wallMs) * 1000);

    const known = sizes.filter((s) => s > 0);
    const avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0;
    const sizeMB = avg > 0 ? Math.round((avg * segs.length) / (1024 * 1024)) : 0;

    return { ok: true, kbps, sizeMB, segCount: isFile ? 0 : segs.length };
  } catch (err) {
    if (opts.signal?.aborted) return fail('已取消');
    return fail(err instanceof Error ? err.message : '探测失败');
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onOuterAbort);
  }
}

/** UI 用的短标签：`820KB/s` / `1.2MB/s`；体积 `≈3.3GB` / `≈740MB` */
export function formatProbeKbps(kbps: number): string {
  if (!kbps || kbps <= 0) return '—';
  if (kbps >= 1024) return `${(kbps / 1024).toFixed(1)}MB/s`;
  return `${kbps}KB/s`;
}

export function formatProbeSize(sizeMB: number): string {
  if (!sizeMB || sizeMB <= 0) return '';
  if (sizeMB >= 1024) return `≈${(sizeMB / 1024).toFixed(1)}GB`;
  return `≈${sizeMB}MB`;
}

/** 按吞吐排出「预计要多久」，让用户在「快但大」和「慢但小」之间做决定 */
export function formatProbeEta(sizeMB: number, kbps: number): string {
  if (!sizeMB || !kbps) return '';
  const secs = (sizeMB * 1024) / kbps;
  if (secs < 90) return `约${Math.round(secs)}秒`;
  const mins = secs / 60;
  if (mins < 90) return `约${Math.round(mins)}分钟`;
  return `约${(mins / 60).toFixed(1)}小时`;
}
