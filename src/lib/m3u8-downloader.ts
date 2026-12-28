import { isProxiedUri, PROXY_BASE } from './m3u8';
import { parseM3u8Playlist, type ParsedPlaylist } from './m3u8-parse';
import { StreamingTransmuxer } from './mp4-transmuxer';
import { DynamicGate, FailureBurst, StallWatchdog, isExpiredAddressError } from './download-watchdog';
import type { DownloadVariant } from './db';

/**
 * 整集离线下载：
 * - 分片并发下载（默认 16，上限 24），单分片 3 次重试，已下载分片写入 Cache Storage
 *   （`libretv-dl-v1` 桶）实现网络层断点——中断后续传不再耗流量；
 * - 停滞看门狗：60s 无新分片即判失败（不再假显示「下载中」），期间地址 4xx
 *   风暴会自动重取播放列表换新签名地址续传，并把在途并发压到 4；
 * - AES-128 解密用 WebCrypto AES-CBC（HLS 标准），不引入 CryptoJS；
 * - 输出：TS 直接顺序拼接；MP4 经 mux.js 流式转封装（边下边写，不聚整集）；
 * - 保存目标（FS Access / 内存）由调用方在用户手势内选好传入，本模块只管写。
 *
 * 文件层断点的现实约束：FS Access 句柄与内存 Blob 都活不过页面刷新，
 * 因此「断点续传」指网络层——刷新后重试同一任务会跳过已下载的分片，
 * 但需要用户重新选择保存位置。
 */

const DL_CACHE_NAME = 'libretv-dl-v1';
/** 建连 / 等响应头的最长等待 */
const SEGMENT_HEADER_TIMEOUT_MS = 30_000;
/**
 * 读取响应体时「多久没收到新数据」才判超时（每收到一块数据就重置）。
 * 旧实现是整包固定 20s 超时：源站对单分片偶尔 20~40s 才吐完，固定超时会误杀，
 * 3 次重试全超时后整集直接失败（实测整集 1462 片下到 121 片处中断）。
 */
const SEGMENT_IDLE_TIMEOUT_MS = 45_000;
const MAX_SEGMENT_RETRIES = 3;
/** 换到备用主机后等响应头的最长等待：比主尝试短，让挂死分片尽快切到可用主机 */
const SEGMENT_ALT_HEADER_TIMEOUT_MS = 15_000;
/**
 * 连续多久没有任何新分片完成就判定任务停滞。取值依据：单分片响应头超时 30s、
 * 响应体静默超时 45s，两者叠加后正常重试还能在 60s 内产出结果；超过 60s 零产出
 * 基本就是「签名地址整体失效 / 主机不可达」，此时界面继续显示「下载中」是骗人的。
 */
const DOWNLOAD_STALL_MS = 60_000;
/** 地址失效风暴时把在途请求压到多少，避免 16 路一起撞死 */
const MIN_SEGMENT_CONCURRENCY = 4;
/** 单个任务最多重取几次播放列表（签名地址过期时用新地址续传） */
const MAX_PLAYLIST_REFRESH = 2;

/**
 * 采集站常把播放列表放在一台主机（如 b3.xxx.com）、分片放在另一台（如 tsb3.xxx.com）。
 * 分片主机的个别边缘节点会「挂死」：TCP 连上了却永远不回响应头——实测某集
 * index1356.jpeg 在 tsb3 上 60s 无任何响应，同一路径换到播放列表主机 b3 上 1.9s 就 200。
 * 因此为分片准备候选地址：原地址 → 播放列表所在主机 → 去掉/加上 ts 前缀的兄弟主机。
 * 主地址超时后自动换下一台主机重试，用户不必手动换源。
 */
export function segmentUrlCandidates(segmentUrl: string, playlistUrl?: string): string[] {
  const out: string[] = [segmentUrl];
  let seg: URL;
  try {
    seg = new URL(segmentUrl);
  } catch {
    return out; // 相对地址（如经 /api/proxy 重写后的同源地址）：不做主机切换
  }
  if (seg.protocol !== 'http:' && seg.protocol !== 'https:') return out;
  const hosts: string[] = [];
  const addHost = (hostname: string, port: string) => {
    if (!hostname || hostname === seg.hostname) return;
    const h = port ? `${hostname}:${port}` : hostname;
    if (!hosts.includes(h)) hosts.push(h);
  };
  // tsb3 → b3 / b3 → tsb3；只对「字母前缀+数字」风格的 CDN 主机名做兄弟猜测
  const sibling = (hostname: string): string => {
    const parts = hostname.split('.');
    const label = parts[0];
    if (!/^[a-z]+[0-9]+$/i.test(label)) return '';
    parts[0] = label.startsWith('ts') && label.length > 2 ? label.slice(2) : `ts${label}`;
    return parts.join('.');
  };
  if (playlistUrl && /^https?:/i.test(playlistUrl)) {
    try {
      const p = new URL(playlistUrl);
      addHost(p.hostname, p.port);
      addHost(sibling(p.hostname), p.port);
    } catch { /* 忽略非法播放列表地址 */ }
  }
  addHost(sibling(seg.hostname), seg.port);
  for (const h of hosts) out.push(`${seg.protocol}//${h}${seg.pathname}${seg.search}`);
  return out;
}

export class PauseResumeController {
  private paused = false;
  private waiters: Array<() => void> = [];

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
    const waiters = this.waiters.splice(0);
    for (const w of waiters) w();
  }

  getPaused(): boolean {
    return this.paused;
  }

  async waitIfPaused(): Promise<void> {
    if (!this.paused) return;
    await new Promise<void>((resolve) => this.waiters.push(resolve));
  }

  destroy(): void {
    this.resume();
  }
}

export interface DownloadProgress {
  current: number;
  total: number;
  percentage: number;
  status: 'downloading' | 'processing' | 'done' | 'error';
  message?: string;
}

/**
 * 分片缓存 key。Cache Storage 的 put/match 只接受 http(s) scheme——
 * 自定义字符串（如 `libretv-dl-v1:dl:...`）会被 URL 解析成同名自定义协议，
 * put 直接抛 "Request scheme ... is unsupported"。因此用一段不会被真实
 * 请求的保留域名构造合法 URL，仅作缓存 key 使用；taskId 经编码避免歧义。
 */
const DL_CHUNK_ORIGIN = 'https://dl.libretv.local';

function dlChunkKey(taskId: string, index: number, rendition = ''): string {
  return `${DL_CHUNK_ORIGIN}/${encodeURIComponent(taskId)}/${rendition}${index}`;
}

/**
 * 是否具备断点缓存能力。Cache Storage 只在安全上下文（HTTPS / localhost）存在，
 * HTTP 部署、部分 WebView 与旧浏览器都没有它。下载链路依赖它暂存分片，
 * 缺了只能提前告知，而不是等 caches.open 抛出裸的 ReferenceError。
 */
export function supportsChunkCache(): boolean {
  return typeof caches !== 'undefined';
}

export async function clearDownloadChunks(taskId: string): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    const cache = await caches.open(DL_CACHE_NAME);
    const keys = await cache.keys();
    const prefix = `${DL_CHUNK_ORIGIN}/${encodeURIComponent(taskId)}/`;
    await Promise.all(keys.filter((r) => r.url.startsWith(prefix)).map((r) => cache.delete(r)));
  } catch { /* 忽略 */ }
}

/**
 * 分片取回失败。retryable=false 表示确定性失败——源站根本没有这个分片（404/410）。
 * 这类缺失在采集站很常见：m3u8 完整列出了整集，但服务器上的分片是转码/上传
 * 不完整的产物。对它重试只会白等（3 次退避共 6 秒），而且最终必然失败——
 * 播放侧 hls.js 会直接跳过这类分片，所以表现为「能播、下不了」。
 */
class SegmentFetchError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean
  ) {
    super(message);
  }
}

async function readWithIdleTimeout(reader: ReadableStreamDefaultReader<Uint8Array>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const idle = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new SegmentFetchError(`读取超时（${SEGMENT_IDLE_TIMEOUT_MS / 1000}s 无数据）`, true)),
      SEGMENT_IDLE_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([reader.read(), idle]);
  } finally {
    clearTimeout(timer);
  }
}

async function readBodyIdle(
  res: Response,
  signal: AbortSignal,
  onActivity?: () => void
): Promise<ArrayBuffer> {
  const body = res.body;
  if (!body) return res.arrayBuffer();
  const reader = body.getReader();
  const onAbort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', onAbort, { once: true });
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const result = await readWithIdleTimeout(reader);
      if (result.done) break;
      if (result.value && result.value.byteLength) {
        chunks.push(result.value);
        total += result.value.byteLength;
        // 只要还有字节在流动就不算停滞——「慢」和「死」的区别在这里，
        // 不能只在分片完成时打点，否则一块下 90 秒的慢源会被误杀
        onActivity?.();
      }
    }
  } catch (err) {
    void reader.cancel().catch(() => {});
    throw err;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out.buffer as ArrayBuffer;
}

function forwardAbort(source: AbortSignal, target: AbortController): () => void {
  const abort = () => target.abort(source.reason);
  if (source.aborted) abort();
  else source.addEventListener('abort', abort, { once: true });
  return () => source.removeEventListener('abort', abort);
}

async function fetchSegment(
  url: string,
  signal: AbortSignal,
  headerTimeoutMs: number = SEGMENT_HEADER_TIMEOUT_MS,
  onActivity?: () => void
): Promise<ArrayBuffer> {
  // 响应头超时：只在「还没拿到响应头」阶段计时，拿到头立刻撤掉——
  // 不能把定时中止信号一直挂在 fetch 上，否则慢速但持续有数据的响应体会被半路掐断
  const headerAbort = new AbortController();
  const detach = forwardAbort(signal, headerAbort);
  const timer = setTimeout(
    () => headerAbort.abort(new DOMException(`响应头超时（${headerTimeoutMs / 1000}s 无响应）`, 'TimeoutError')),
    headerTimeoutMs
  );
  try {
    const res = await fetch(url, {
      signal: headerAbort.signal, headers: { Accept: '*/*' },
    }).finally(() => clearTimeout(timer));
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      // 5xx / 408 / 429 多为源站抖动或限流，其余 4xx 视为确定性失败。
      const retryable = res.status >= 500 || res.status === 408 || res.status === 429;
      throw new SegmentFetchError(`HTTP ${res.status}`, retryable);
    }
    return await readBodyIdle(res, signal, onActivity);
  } finally {
    clearTimeout(timer);
    detach();
  }
}

const TS_PACKET_SIZE = 188;
const TS_SYNC_BYTE = 0x47;

function isTsSyncAt(u8: Uint8Array, off: number): boolean {
  if (u8[off] !== TS_SYNC_BYTE) return false;
  if (off + TS_PACKET_SIZE < u8.length) return u8[off + TS_PACKET_SIZE] === TS_SYNC_BYTE;
  return true;
}

/**
 * 部分采集站把 TS 分片伪装成 .jpeg（在纯 TS 流前拼一段 JPEG 文件头）。
 * 浏览器播放侧能自己找同步偏移，但下载缓存与 MP4 转封装需要干净的 TS：这里剥离伪装前缀。
 * 正常 TS（首字节即 0x47）原样返回；找不到任何 TS 同步特征（可能是真图片/坏数据）也原样返回。
 */
export function stripTsContainerPrefix(buf: ArrayBuffer): ArrayBuffer {
  const u8 = new Uint8Array(buf);
  if (u8.length < TS_PACKET_SIZE) return buf;
  if (isTsSyncAt(u8, 0)) return buf;
  const limit = Math.min(u8.length - TS_PACKET_SIZE, 1024);
  for (let off = 1; off <= limit; off++) {
    if (u8[off] === TS_SYNC_BYTE && isTsSyncAt(u8, off)) return buf.slice(off);
  }
  return buf;
}

/**
 * 取回单个分片（含退避重试 + 备用主机故障切换）。返回 undefined 表示任务已中止，调用方应直接 return。
 * 4xx 视为确定性缺失：没有备用主机可换时立刻抛错并提示换源，不做无谓的退避重试。
 */
async function fetchSegmentWithRetry(
  url: string,
  index: number,
  signal: AbortSignal,
  playlistUrl?: string,
  onActivity?: () => void
): Promise<ArrayBuffer | undefined> {
  const candidates = segmentUrlCandidates(url, playlistUrl);
  let lastErr: unknown;
  for (let attempt = 0; attempt < MAX_SEGMENT_RETRIES; attempt++) {
    if (signal.aborted) return undefined;
    const target = candidates[attempt % candidates.length];
    const isPrimary = target === candidates[0];
    try {
      return await fetchSegment(
        target,
        signal,
        isPrimary ? SEGMENT_HEADER_TIMEOUT_MS : SEGMENT_ALT_HEADER_TIMEOUT_MS,
        onActivity
      );
    } catch (err) {
      if (signal.aborted) return undefined;
      lastErr = err;
      if (err instanceof SegmentFetchError && !err.retryable) {
        // 主地址 4xx：先给备用主机一次机会（可能是单个边缘节点缺文件 / 防盗链差异）；
        // 备用主机也 4xx、或本来就没有备用主机，才判定源站确定性缺失
        if (!(isPrimary && candidates.length > 1)) {
          throw new Error(`分片 ${index} 源站缺失（${err.message}），该来源无法完整下载，建议更换来源`);
        }
      }
      if (attempt + 1 < MAX_SEGMENT_RETRIES) {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
  }
  const detail = lastErr instanceof Error && lastErr.message ? `：${lastErr.message}` : '';
  throw new Error(`分片 ${index} 下载失败（已重试 ${MAX_SEGMENT_RETRIES} 次${detail}）`);
}

/**
 * HLS AES-128 分片解密（AES-CBC / PKCS7）。
 * IV 规则（RFC 8216 §4.3.2.4）：KEY 带IV 属性时全部分片共用；**无 IV 属性时
 * IV = 分片的媒体序列号（16 字节大端）**，逐分片递增——恒用零向量会导致
 * 首片恰好正确、后续全部解密失败。
 */
function ivForSegment(mediaSequence: number, segmentIndexZeroBased: number): Uint8Array {
  const seq = BigInt(mediaSequence + segmentIndexZeroBased);
  const iv = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    iv[15 - i] = Number((seq >> BigInt(8 * i)) & 0xffn);
  }
  return iv;
}

function hexToBytes(hex: string): Uint8Array {
  return Uint8Array.from(hex.padStart(32, '0').slice(0, 32).match(/.{2}/g)!.map((h) => parseInt(h, 16)));
}

export async function decryptSegment(
  data: ArrayBuffer,
  key: BufferSource,
  ivHex: string | undefined,
  mediaSequence: number,
  segmentIndexZeroBased: number
): Promise<ArrayBuffer> {
  const iv = ivHex ? hexToBytes(ivHex) : ivForSegment(mediaSequence, segmentIndexZeroBased);
  const cryptoKey = await crypto.subtle.importKey('raw', key, 'AES-CBC', false, ['decrypt']);
  return crypto.subtle.decrypt({ name: 'AES-CBC', iv: iv as BufferSource }, cryptoKey, data);
}

export interface DownloadJobOptions {
  taskId: string;
  url: string;
  title: string;
  format: 'TS' | 'MP4';
  variant?: DownloadVariant;
  preferredHeight?: number;
  estimatedBytes?: number;
  concurrency?: number;
  signal: AbortSignal;
  pause: PauseResumeController;
  onProgress: (p: DownloadProgress) => void;
  /** 在用户手势内选好的保存目标 */
  target: import('./download-saver').SaveTarget;
  /**
   * 经服务器中转下载：m3u8 改由 /api/proxy 拉取，返回内容里的分片/key 已按代理
   * 地址重写，于是整集流量同源经过服务器——源站跨域 / 防盗链 / 混合内容导致
   * 直连失败时的兜底。默认关闭（服务器带宽成本由部署者承担）。
   */
  proxy?: boolean;
  /**
   * 探测到地址是「直链影片」（非 HLS）时的接管回调：返回 true 表示已交给浏览器
   * 原生下载，本函数立即结束，不再拉流写内存。手机/平板浏览器用它避开
   * 整片进内存拼 Blob（iOS 不认 <a download>、Android 大 blob 会杀标签页）。
   * 传入的地址是实际探测成功的候选（可能是直连，也可能是 /api/proxy 形态）。
   */
  handOffDirectFile?: (resolvedUrl: string) => boolean;
  /**
   * 停滞判定时长，默认 60s：连续这么久没有任何字节返回即主动失败，
   * 不再挂着「下载中」骗用户。调小主要给单测和极端慢源场景。
   */
  stallMs?: number;
}

/**
 * 滑窗并发流式下载并按序写出分片：
 * - 并发数默认 12（窗口上限 2×并发），既比原先单线程串行快 8~12 倍，
 *   又把内存占用严格限制在最多二十来个分片（约 20~30MB），2GB 大片也不会撑爆内存；
 * - 写盘严格按 1..total 顺序执行，支持 AES-128 解密、伪装 JPEG 剥离与流式 MP4 转封装；
 * - 内置停滞看门狗，避免单个挂死分片让整个下载永久卡住。
 */
async function runStreamingJob(ctx: {
  parsed: ParsedPlaylist;
  format: 'TS' | 'MP4';
  aesKey?: ArrayBuffer;
  target: DownloadJobOptions['target'];
  pause: PauseResumeController;
  signal: AbortSignal;
  total: number;
  concurrency: number;
  stallMs: number;
  report: (current: number, total: number, status: DownloadProgress['status']) => void;
  /** 播放列表地址：分片主地址超时时用它所在主机作为备用（见 segmentUrlCandidates） */
  playlistUrl?: string;
}): Promise<void> {
  const { parsed, format, aesKey, target, pause, signal, total, report, playlistUrl } = ctx;
  const workerCount = Math.min(Math.max(ctx.concurrency, 1), 12, Math.max(total, 1));
  const windowSize = Math.max(workerCount * 2, 4);
  const transmuxer =
    format === 'MP4' ? new StreamingTransmuxer(target, { durationSeconds: parsed.totalDuration }) : undefined;

  const streamAbort = new AbortController();
  const detach = forwardAbort(signal, streamAbort);
  let stallError: Error | undefined;
  const watchdog = new StallWatchdog({
    stallMs: ctx.stallMs,
    intervalMs: Math.max(200, Math.floor(ctx.stallMs / 5)),
  });
  watchdog.touch();
  watchdog.start((idle) => {
    if (pause.getPaused()) {
      watchdog.touch();
      return;
    }
    stallError = new Error(
      `下载停滞：${Math.round(idle / 1000)} 秒没有任何数据返回（片源地址可能已过期或被限流），请点重试，或到「切换资源」换一个更快的来源`
    );
    streamAbort.abort();
  });

  const ready = new Map<number, ArrayBuffer>();
  let nextToFetch = 1;
  let nextToWrite = 1;
  let completed = 0;
  let firstError: unknown;
  const writeWaiters: Array<() => void> = [];
  const fetchWaiters: Array<() => void> = [];

  const wakeWriters = () => {
    const list = writeWaiters.splice(0);
    for (const w of list) w();
  };
  const wakeFetchers = () => {
    const list = fetchWaiters.splice(0);
    for (const w of list) w();
  };

  const waitForNextReady = () =>
    new Promise<void>((resolve) => {
      if (ready.has(nextToWrite) || streamAbort.signal.aborted || firstError) {
        resolve();
        return;
      }
      writeWaiters.push(resolve);
    });

  const waitForWindowSlot = () =>
    new Promise<void>((resolve) => {
      if (nextToFetch - nextToWrite < windowSize || streamAbort.signal.aborted || firstError) {
        resolve();
        return;
      }
      fetchWaiters.push(resolve);
    });

  const worker = async () => {
    while (!streamAbort.signal.aborted && !firstError) {
      await pause.waitIfPaused();
      if (streamAbort.signal.aborted || firstError) return;
      while (nextToFetch - nextToWrite >= windowSize && !streamAbort.signal.aborted && !firstError) {
        await waitForWindowSlot();
      }
      if (streamAbort.signal.aborted || firstError) return;
      const index = nextToFetch;
      if (index > total) return;
      nextToFetch += 1;
      try {
        const buffer = await fetchSegmentWithRetry(
          parsed.segments[index - 1].url,
          index,
          streamAbort.signal,
          playlistUrl,
          () => watchdog.touch()
        );
        if (!buffer) return;
        watchdog.touch();
        ready.set(index, buffer);
        completed += 1;
        report(completed, total, 'downloading');
        if (index === nextToWrite) wakeWriters();
      } catch (err) {
        if (!firstError && !streamAbort.signal.aborted) {
          firstError = err;
          streamAbort.abort();
          wakeWriters();
          wakeFetchers();
        }
        return;
      }
    }
  };

  const writer = async () => {
    while (nextToWrite <= total && !streamAbort.signal.aborted && !firstError) {
      while (!ready.has(nextToWrite) && !streamAbort.signal.aborted && !firstError) {
        await waitForNextReady();
      }
      if (streamAbort.signal.aborted || firstError) return;
      const idx = nextToWrite;
      const buffer = ready.get(idx)!;
      ready.delete(idx);
      nextToWrite += 1;
      wakeFetchers();
      try {
        let data: ArrayBuffer = buffer;
        if (aesKey && parsed.aesConf) {
          data = await decryptSegment(buffer, aesKey, parsed.aesConf.iv, parsed.mediaSequence, idx - 1);
        }
        data = stripTsContainerPrefix(data);
        if (transmuxer) await transmuxer.pushAndTransmux(new Uint8Array(data));
        else await target.write(new Uint8Array(data));
      } catch (err) {
        if (!firstError) {
          firstError = err;
          streamAbort.abort();
          wakeFetchers();
        }
        return;
      }
    }
  };

  try {
    await Promise.all([writer(), ...Array.from({ length: workerCount }, worker)]);
  } finally {
    watchdog.stop();
    detach();
    ready.clear();
  }

  if (stallError) throw stallError;
  if (firstError) throw firstError;
  if (signal.aborted) return;
  if (transmuxer) await transmuxer.finish();
  else await target.close();
}

/**
 * 把解析阶段的失败翻译成可操作的原因。浏览器直连被 CORS / 混合内容 / DNS 拦下时，
 * fetch 只会给出 `TypeError: Failed to fetch`——对用户没有任何信息量。而下载链路
 * 没有播放器那样的代理回退（player-shell 遇直连致命错误会改走 /api/proxy），
 * 所以「能播不能下」多半卡在这里，必须把下一步该做什么讲清楚。
 */
function describeParseFailure(url: string, err: unknown): string {
  const reason = err instanceof Error ? err.message : '未知错误';
  const base = `播放列表解析失败：${reason}`;
  if (!/failed to fetch|networkerror|load failed/i.test(reason)) return base;
  if (isMixedContentBlocked(url)) {
    return `${base}——该来源是 HTTP 地址，HTTPS 页面无法直连下载（混合内容被拦截），建议更换来源`;
  }
  return `${base}——无法直连该来源（跨域限制或域名不可达），建议更换来源`;
}

/** 页面是 HTTPS 而目标是 http:// 时，浏览器按混合内容策略直接拦截 */
function isMixedContentBlocked(target: string): boolean {
  if (typeof location === 'undefined' || location.protocol !== 'https:') return false;
  return /^http:\/\//i.test(target);
}

/**
 * 直链影片（mp4 / mkv / webm 等非 HLS 地址）：把响应体边读边写到保存目标。
 * 进度按「已写字节 / 总字节」上报；源站不给 Content-Length 时 total 传 0，
 * DownloadManager 只显示已下载 MB 数。
 */
async function streamResponseToFile(
  res: Response,
  ctx: {
    signal: AbortSignal;
    pause: PauseResumeController;
    target: DownloadJobOptions['target'];
    report: (current: number, total: number, status: DownloadProgress['status']) => void;
  }
): Promise<void> {
  const { signal, pause, target, report } = ctx;
  const body = res.body;
  if (!body) throw new Error('直链下载失败：响应为空');
  const reportedSize = Number(res.headers.get('content-length') || 0);
  const encoded = res.headers.get('content-encoding');
  const total = (!encoded || encoded === 'identity') && Number.isSafeInteger(reportedSize) && reportedSize > 0 ? reportedSize : 0;
  if (res.status === 206) {
    const range = res.headers.get('content-range')?.match(/^bytes 0-(\d+)\/(\d+)$/i);
    if (!range || Number(range[1]) + 1 !== Number(range[2]) || (total && Number(range[2]) !== total)) {
      void body.cancel().catch(() => {});
      throw new Error('源站只返回了部分影片，请更换来源后重试');
    }
  }
  const reader = body.getReader();
  let received = 0;
  let finished = false;
  report(0, total, 'downloading');
  try {
    await target.prepare?.(total);
    for (;;) {
      if (signal.aborted) return;
      await pause.waitIfPaused();
      if (signal.aborted) return;
      const { done, value } = await readWithIdleTimeout(reader);
      if (done) {
        finished = true;
        break;
      }
      if (!value || value.byteLength === 0) continue;
      await target.write(value);
      received += value.byteLength;
      report(received, total, 'downloading');
    }
  } catch (err) {
    if (signal.aborted) return; // 用户取消：交由调用方按 aborted 处理
    throw err;
  } finally {
    if (!finished) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (signal.aborted) return;
  if (total && received !== total) throw new Error('影片下载不完整，请重试');
  await target.close();
  report(total || received, total || received, 'done');
}

/** 未标记类型的数据只读一个很短的前缀，避免把未知长度的影片读进内存。 */
async function hasPlaylistHeader(response: Response): Promise<boolean> {
  const reader = response.clone().body?.getReader();
  if (!reader) return false;
  const decoder = new TextDecoder();
  let prefix = '';
  try {
    while (prefix.length < 1024) {
      const { value, done } = await readWithIdleTimeout(reader);
      if (done) break;
      prefix += decoder.decode(value.subarray(0, 1024), { stream: true });
      if (/#EXTM3U|#EXTINF/i.test(prefix)) return true;
      if (/[^\s#]/.test(prefix) && !prefix.trimStart().startsWith('#')) return false;
    }
    return false;
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function downloadCandidates(url: string, proxy?: boolean): string[] {
  if (isProxiedUri(url)) return [url];
  const proxied = `${PROXY_BASE}${encodeURIComponent(url)}`;
  return proxy ? [proxied] : [url, proxied];
}

function contentLength(response: Response): number {
  const size = Number(response.headers.get('content-length'));
  return Number.isSafeInteger(size) && size > 0 ? size : 0;
}

async function downloadResponseKind(response: Response): Promise<'hls' | 'file' | 'error'> {
  const type = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (type.includes('mpegurl')) return 'hls';
  if (type.includes('text/html') || type.includes('application/json')) return 'error';
  if (/^(video|audio)\//.test(type) || type.includes('mp4') || contentLength(response) > 2 * 1024 * 1024) return 'file';
  return (await hasPlaylistHeader(response)) ? 'hls' : 'file';
}

export interface DownloadOption {
  variant?: DownloadVariant;
  estimatedBytes?: number;
}

export async function inspectDownload(url: string, proxy: boolean, signal: AbortSignal): Promise<DownloadOption[]> {
  for (const candidate of downloadCandidates(url, proxy)) {
    if (signal.aborted) break;
    try {
      const response = await fetch(candidate, { signal });
      let kind: Awaited<ReturnType<typeof downloadResponseKind>>;
      try {
        kind = response.ok ? await downloadResponseKind(response) : 'error';
      } finally {
        void response.body?.cancel().catch(() => {});
      }
      if (kind === 'error') continue;
      if (kind === 'file') return [{ estimatedBytes: contentLength(response) || undefined }];

      const parsed = await parseM3u8Playlist(candidate, 0, undefined, { signal });
      if (parsed.variants?.length) {
        return [...parsed.variants].sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth)
          .map(({ height, bandwidth }) => ({
            variant: { height, bandwidth },
            estimatedBytes: Math.round(bandwidth * parsed.totalDuration / 8) || undefined,
          }));
      }

      const sample = parsed.segments[Math.floor(parsed.segments.length / 2)];
      if (!sample?.duration) return [{}];
      const headers = await fetch(sample.url, { method: 'HEAD', signal }).catch(() => null);
      const length = headers?.ok ? contentLength(headers) : 0;
      return [{ estimatedBytes: Math.round(length * parsed.totalDuration / sample.duration) || undefined }];
    } catch {
      // 预览失败仍可用默认画质下载，下载器会重新探测地址。
    }
  }
  return [{}];
}

/**
 * 执行一次整集下载。调用方（DownloadManager）负责：
 * 选择保存目标、构造 AbortSignal/PauseResumeController、
 * 更新 Dexie 任务状态；本函数只负责解析 → 并发下载 → 顺序写出。
 */
export async function runDownloadJob(opts: DownloadJobOptions): Promise<void> {
  const hardStop = new AbortController();
  const detach = forwardAbort(opts.signal, hardStop);
  try {
    await downloadWithSignal(opts, hardStop);
  } finally {
    detach();
  }
}

async function downloadWithSignal(opts: DownloadJobOptions, hardStop: AbortController): Promise<void> {
  const { taskId, url, format, pause, onProgress, target } = opts;
  const concurrency = Math.min(Math.max(opts.concurrency ?? 16, 1), 24);
  const jobSignal = hardStop.signal;

  const report = (current: number, total: number, status: DownloadProgress['status'], message?: string) => {
    onProgress({
      current,
      total,
      percentage: total > 0 ? Math.round((current / total) * 100) : 0,
      status,
      message,
    });
  };

  // —— 解析 / 直链分流 ——
  // 候选地址：默认直连；直连失败（跨域 / 防盗链 / 混合内容）时自动改用同源
  // /api/proxy 再试一次——与播放器 player-shell 的代理回退一致，用户不必先去
  // 设置里手动打开「下载中转」。显式开了中转或地址已是代理形态则直接用代理。
  const candidates = downloadCandidates(url, opts.proxy);
  const parseOptions = { signal: jobSignal, variant: opts.variant, preferAtMost: opts.preferredHeight !== undefined };

  let parsed: ParsedPlaylist | undefined;
  let playlistUrl = url;
  let lastErr: unknown;
  for (const cand of candidates) {
    let probe: Response;
    try {
      probe = await fetch(cand, { signal: jobSignal, headers: { Accept: '*/*' } });
    } catch (err) {
      lastErr = err;
      continue;
    }
    if (!probe.ok) {
      lastErr = new Error(`m3u8 拉取失败：HTTP ${probe.status}`);
      void probe.body?.cancel().catch(() => {});
      continue;
    }
    const kind = await downloadResponseKind(probe);
    if (kind === 'error' || (kind === 'file' && opts.variant)) {
      lastErr = new Error(kind === 'error' ? '源站返回了网页而不是视频，可能被防盗链拦截' : '所选清晰度已不可用，请重新选择');
      void probe.body?.cancel().catch(() => {});
      continue;
    }
    if (kind === 'file') {
      // 手机/平板：直链影片不进内存，改成浏览器原生接管，本任务到此结束。
      if (opts.handOffDirectFile) {
        let handedOff = false;
        try {
          handedOff = opts.handOffDirectFile(cand) === true;
        } catch {
          handedOff = false;
        }
        if (handedOff) {
          try { await probe.body?.cancel(); } catch { /* 忽略 */ }
          report(1, 1, 'done');
          return;
        }
      }
      // 直链影片：按文件流边读边写，不走分片解析
      await streamResponseToFile(probe, { signal: jobSignal, pause, target, report });
      return;
    }
    // 探测返回的播放列表文本不再需要（parseM3u8Playlist 会自行拉取并解析 master 变体）
    try { await probe.body?.cancel(); } catch { /* 忽略 */ }
    try {
      const candidate = await parseM3u8Playlist(cand, 0, opts.preferredHeight || undefined, parseOptions);
      if (opts.variant && !candidate.variants?.length) throw new Error('所选清晰度已不可用，请重新选择');
      parsed = candidate;
      playlistUrl = cand;
      lastErr = undefined;
      break;
    } catch (err) {
      lastErr = err;
    }
  }
  if (!parsed) {
    throw new Error(describeParseFailure(url, lastErr));
  }
  if (parsed.byterange) throw new Error('该集使用 BYTERANGE 分片，暂不支持下载');

  const total = parsed.segments.length;
  const batchVariant = opts.preferredHeight !== undefined ? parsed.selectedVariant : undefined;
  const estimatedBytes = opts.estimatedBytes ?? Math.round((batchVariant?.bandwidth ?? 0) * parsed.totalDuration / 8);
  report(0, total, 'downloading');
  await target.prepare?.(estimatedBytes);

  // —— AES key 预取 ——
  let aesKey: ArrayBuffer | undefined;
  if (parsed.aesConf) {
    const res = await fetch(parsed.aesConf.uri, { signal: jobSignal });
    if (!res.ok) throw new Error(`解密密钥加载失败：HTTP ${res.status}`);
    aesKey = await res.arrayBuffer();
  }

  // 直写文件时采用滑窗并发流水线（最多 12 路并发、内存上限约 24 片），兼顾速度与低内存。
  const stallMs = Math.max(1_000, Math.floor(opts.stallMs ?? DOWNLOAD_STALL_MS));
  if (target.diskBacked || !supportsChunkCache()) {
    await runStreamingJob({
      parsed,
      format,
      aesKey,
      target,
      pause,
      signal: jobSignal,
      total,
      concurrency,
      stallMs,
      report,
      playlistUrl,
    });
    if (!jobSignal.aborted) report(total, total, 'done');
    return;
  }

  // —— 并发下载分片（Cache Storage 断点） ——
  const cache = await caches.open(DL_CACHE_NAME);
  const rendition = batchVariant ? `${batchVariant.height}-${batchVariant.bandwidth}/` : '';
  const chunkKey = (index: number) => dlChunkKey(taskId, index, rendition);
  let cursor = 0;
  // 恢复：统计已有分片数作为起点
  let current = 0;
  for (let i = 1; i <= total; i++) {
    if (await cache.match(new Request(chunkKey(i)))) current += 1;
  }
  report(current, total, 'downloading');

  // 看门狗与限流状态。原先的行为是：分片签名地址过期后 worker 一路抛错、
  // 任务被 hardStop 掐掉，但若是「挂死型」失败（既不返回也不报错），
  // 任务就永远停在「下载中」，用户看到 13% 卡半小时——这里改为
  // 60s 零产出即主动判失败，并在判定为地址过期时先重取播放列表续传。
  const playlist = parsed;
  const gate = new DynamicGate(concurrency);
  const failures = new FailureBurst();
  let refreshes = 0;
  let stallError: Error | undefined;
  const watchdog = new StallWatchdog({
    stallMs,
    intervalMs: Math.max(200, Math.floor(stallMs / 5)),
  });
  watchdog.touch();
  watchdog.start((idle) => {
    // 用户主动暂停时没有新分片是正常现象，不能误判为停滞
    if (pause.getPaused()) {
      watchdog.touch();
      return;
    }
    stallError = new Error(
      `下载停滞：${Math.round(idle / 1000)} 秒没有任何数据返回（片源地址可能已过期或被限流），请点重试，或到「切换资源」换一个更快的来源`
    );
    hardStop.abort();
  });

  /** 用同一播放列表地址重解析一次，拿到新签名的分片地址；分片数不一致时保守放弃 */
  const refreshPlaylist = async (): Promise<boolean> => {
    try {
      const next = await parseM3u8Playlist(playlistUrl, 0, opts.preferredHeight || undefined, {
        ...parseOptions, variant: batchVariant ?? opts.variant,
      });
      if ((batchVariant || opts.variant) && !next.selectedVariant) return false;
      if (opts.preferredHeight !== undefined && !batchVariant && next.selectedVariant) return false;
      if (next.segments.length !== total) return false;
      playlist.segments = next.segments;
      if (next.aesConf && playlist.aesConf) playlist.aesConf = next.aesConf;
      return true;
    } catch {
      return false;
    }
  };

  const worker = async (): Promise<void> => {
    while (cursor < total) {
      if (jobSignal.aborted) return;
      await pause.waitIfPaused();
      const index = ++cursor; // 1 基
      if (jobSignal.aborted) return;
      await pause.waitIfPaused();
      const cached = await cache.match(new Request(chunkKey(index)));
      if (cached) {
        // 已在恢复预统计里计入，不再累加——否则续传时进度重复计数超过 100%
        watchdog.touch();
        continue;
      }
      let buffer: ArrayBuffer | undefined;
      // 内层只在「地址失效」这一类失败上重试：先重取播放列表换新签名地址，
      // 同一分片最多随重取重试一次，全局最多重取 MAX_PLAYLIST_REFRESH 次；
      // 其它失败沿用原有语义直接抛出，不改已有的换源/重试提示文案。
      // 注意必须在「第一个 4xx 就尝试重取」——fetchSegmentWithRetry 对确定性
      // 缺失是立即抛错的，若等到攒够 N 次才重取，永远等不到。
      let refreshedForThisIndex = false;
      for (;;) {
        if (jobSignal.aborted) return;
        try {
          buffer = await gate.run(() =>
            fetchSegmentWithRetry(
              playlist.segments[index - 1].url,
              index,
              jobSignal,
              playlistUrl,
              () => watchdog.touch()
            )
          );
          break;
        } catch (err) {
          if (jobSignal.aborted) return;
          if (!isExpiredAddressError(err)) throw err;
          failures.record();
          // 瞬断成风（窗口内 ≥2 次）才压并发：偶发单片 404 多是源站本身缺片，
          // 不该因此把整集降速
          if (failures.count() >= 2 && gate.limit > MIN_SEGMENT_CONCURRENCY) {
            gate.setCapacity(MIN_SEGMENT_CONCURRENCY);
          }
          if (!refreshedForThisIndex && refreshes < MAX_PLAYLIST_REFRESH) {
            refreshedForThisIndex = true;
            if (await refreshPlaylist()) {
              refreshes += 1;
              failures.reset();
              watchdog.touch();
              continue; // 用新地址把同一分片再来一次
            }
          }
          throw err;
        }
      }
      if (!buffer) return;
      watchdog.touch();
      // 伪装成 .jpeg 的 TS：缓存前剥掉 JPEG 头，缓存里统一是纯 TS
      const payload = stripTsContainerPrefix(buffer);
      try {
        await cache.put(
          new Request(chunkKey(index)),
          new Response(payload.slice(0), { headers: { 'Content-Type': 'video/mp2t' } })
        );
      } catch (err) {
        // 配额不足等存储层错误：浏览器原文（QuotaExceededError）用户看不懂
        throw new Error(
          `分片缓存写入失败（浏览器存储空间可能不足）：${err instanceof Error ? err.message : String(err)}`
        );
      }
      current += 1;
      report(current, total, 'downloading');
    }
  };
  try {
    await Promise.all(Array.from({ length: concurrency }, worker));
  } catch (err) {
    // 先把在途的其它 worker 掐掉再向上抛：任务已判失败，不该继续耗流量
    watchdog.stop();
    hardStop.abort();
    throw err;
  }
  watchdog.stop();
  // 停滞判定优先于「用户取消」：aborted 是看门狗自己触发的，必须报出来，
  // 否则又会退回成静默停摆
  if (stallError) throw stallError;
  if (jobSignal.aborted) return;

  // —— 顺序写出（转封装 / 拼接） ——
  report(total, total, 'processing');
  if (format === 'MP4') {
    // 传入整集时长：mux.js 恒把 moov 时长写成 0xFFFFFFFF（timescale 90000
    // → 播放器显示 13:15:21），必须在写出 initSegment 前回填真实值
    const transmuxer = new StreamingTransmuxer(target, { durationSeconds: parsed.totalDuration });
    for (let i = 1; i <= total; i++) {
      if (jobSignal.aborted) return;
      await pause.waitIfPaused();
      const resp = await cache.match(new Request(chunkKey(i)));
      if (!resp) throw new Error(`分片 ${i} 缓存丢失，请重试`);
      let data = await resp.arrayBuffer();
      if (aesKey && parsed.aesConf) {
        data = await decryptSegment(data, aesKey, parsed.aesConf.iv, parsed.mediaSequence, i - 1);
      }
      data = stripTsContainerPrefix(data);
      await transmuxer.pushAndTransmux(new Uint8Array(data));
    }
    await transmuxer.finish();
  } else {
    for (let i = 1; i <= total; i++) {
      if (jobSignal.aborted) return;
      await pause.waitIfPaused();
      const resp = await cache.match(new Request(chunkKey(i)));
      if (!resp) throw new Error(`分片 ${i} 缓存丢失，请重试`);
      let data = await resp.arrayBuffer();
      if (aesKey && parsed.aesConf) {
        data = await decryptSegment(data, aesKey, parsed.aesConf.iv, parsed.mediaSequence, i - 1);
      }
      data = stripTsContainerPrefix(data);
      await target.write(new Uint8Array(data));
    }
    await target.close();
  }
  report(total, total, 'done');
}
