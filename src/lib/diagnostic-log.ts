export const DIAGNOSTICS_KEY = 'libretv:diagnostics:v1';
export const DIAGNOSTICS_CHANGED = 'libretv:diagnostics-changed';
export const DIAGNOSTICS_LIMIT = 80;
export const DIAGNOSTICS_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const DIAGNOSTICS_BATCH_LIMIT = 10;
export const DIAGNOSTICS_UPLOAD_KEY = 'libretv:diagnostics-auto-upload';
const MERGE_WINDOW_MS = 10_000;
const MAX_STORAGE_CHARS = 64_000;
const CHUNK_HASH = /^[a-f\d]{8,32}$/i;
const REPORT_ID = /^[a-f\d]{32}$/;

export const diagnosticLabels = {
  'page-render': '页面渲染异常',
  'root-render': '应用启动异常',
  'runtime-error': '脚本运行异常',
  'promise-error': '未处理的异步异常',
  'asset-error': '应用脚本加载失败',
  'ui-error': '界面显示错误提示',
  'api-network': '接口连接失败',
  'api-response': '接口返回错误',
  'api-json': '接口响应格式错误',
  'search-error': '搜索未完成',
  'search-partial': '部分搜索片源失败',
  'playback-error': '视频无法播放',
  'playback-stall': '视频持续缓冲',
  'source-switch-error': '获取换源列表失败',
  'download-error': '下载失败',
  'sync-error': '账号数据同步失败',
  'game-save-error': '游戏存档读取或保存失败',
  'manual-broken': '手动记录 · 功能无法使用',
  'manual-unexpected': '手动记录 · 操作结果异常',
  'manual-slow': '手动记录 · 响应缓慢',
} as const;

type DiagnosticKind = keyof typeof diagnosticLabels;
const PAGES = ['/', '/watch', '/downloads', '/live', '/platform-live', '/login', '/client',
  '/map', '/space', '/game', '/comic', '/music', '/ai', '/memory', '/github', '/admin', '/diagnostics', 'other'] as const;
const FEATURES = ['search', 'playback', 'download', 'sync', 'login', 'live', 'game', 'other'] as const;
const API_GROUPS = ['status', 'auth', 'search', 'detail', 'sync', 'source', 'source-list',
  'quality', 'client', 'live', 'map', 'users', 'admin', 'douban', 'local-list', 'other'] as const;
const REASONS = ['network', 'timeout', 'storage', 'decode', 'unsupported', 'type', 'reference', 'syntax', 'unknown'] as const;
const CHUNK = /^\/_next\/static\/chunks\/(?:[a-z0-9_-]+\/)*[a-z0-9_.-]+\.js$/i;

export interface DiagnosticEntry {
  kind: DiagnosticKind;
  at: number;
  firstAt: number;
  count: number;
  page: typeof PAGES[number];
  feature?: typeof FEATURES[number];
  api?: typeof API_GROUPS[number];
  reason?: typeof REASONS[number];
  status?: number;
  affected?: number;
  digest?: string;
  asset?: string;
  build?: string;
  line?: number;
  column?: number;
}

type DiagnosticContext = Pick<DiagnosticEntry, 'feature' | 'api' | 'reason' | 'status' | 'affected' |
  'digest' | 'asset' | 'line' | 'column'>;

type LocalEntry = DiagnosticEntry & { reportId?: string; uploadedCount?: number };
export type DiagnosticReport = Omit<DiagnosticEntry, 'asset'> & { id: string; chunk?: string };

let memory: LocalEntry[] = [];
let usingMemory = false;
let uploadPreference: boolean | undefined;
let uploadTimer: ReturnType<typeof setTimeout> | undefined;
let uploading = false;
let nextUploadAt = 0;
let retryDelay = 5_000;

function oneOf<T extends string>(values: readonly T[], value: unknown): T | undefined {
  return typeof value === 'string' ? values.find((item) => item === value) : undefined;
}

function integer(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : undefined;
}

function safeContext(input: Record<string, unknown>): DiagnosticContext & { build?: string } {
  return {
    feature: oneOf(FEATURES, input.feature),
    api: oneOf(API_GROUPS, input.api),
    reason: oneOf(REASONS, input.reason),
    status: integer(input.status, 0, 599),
    affected: integer(input.affected, 1, 1000),
    // Next.js 的 digest 是用于与服务端日志关联的数字散列。
    digest: typeof input.digest === 'string' && /^\d{1,20}$/.test(input.digest) ? input.digest : undefined,
    asset: typeof input.asset === 'string' && input.asset.length <= 180 && CHUNK.test(input.asset) ? input.asset : undefined,
    build: typeof input.build === 'string' && /^[a-f\d]{8,32}$/i.test(input.build) ? input.build : undefined,
    line: integer(input.line, 1, 10_000_000),
    column: integer(input.column, 1, 10_000_000),
  };
}

function parseEntry(raw: unknown, now: number): DiagnosticEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const input = raw as Record<string, unknown>;
  const kind = oneOf(Object.keys(diagnosticLabels) as DiagnosticKind[], input.kind);
  const page = oneOf(PAGES, input.page);
  const at = integer(input.at, now - DIAGNOSTICS_MAX_AGE_MS, now + 60_000);
  const firstAt = at === undefined ? undefined : integer(input.firstAt, 0, at);
  const count = integer(input.count, 1, 9999);
  if (!kind || !page || at === undefined || firstAt === undefined || count === undefined) return null;
  return { kind, page, at, firstAt, count, ...safeContext(input) };
}

export function parseDiagnosticReport(raw: unknown, now = Date.now()): DiagnosticReport | null {
  if (!raw || typeof raw !== 'object') return null;
  const input = raw as Record<string, unknown>;
  if (typeof input.id !== 'string' || !REPORT_ID.test(input.id)) return null;
  const parsed = parseEntry(input, now);
  if (!parsed) return null;
  const chunk = typeof input.chunk === 'string' && CHUNK_HASH.test(input.chunk) ? input.chunk : undefined;
  delete parsed.asset;
  return { ...parsed, id: input.id, chunk, line: chunk ? parsed.line : undefined, column: chunk ? parsed.column : undefined };
}

function readLocalEntries(now = Date.now(), includeUpload = true): LocalEntry[] {
  if (typeof window === 'undefined') return [];
  let rows: unknown = memory;
  try {
    if (!usingMemory) {
      const raw = window.localStorage.getItem(DIAGNOSTICS_KEY);
      rows = raw && raw.length <= MAX_STORAGE_CHARS ? JSON.parse(raw) : [];
    }
  } catch { /* 存储受限时保留本次会话的日志 */ }
  if (!Array.isArray(rows)) return [];
  return rows.slice(-DIAGNOSTICS_LIMIT).flatMap((row) => {
    const entry = parseEntry(row, now);
    if (!entry) return [];
    if (!includeUpload) return [entry];
    const { reportId, uploadedCount } = row as LocalEntry;
    return typeof reportId === 'string' && REPORT_ID.test(reportId)
      ? [{ ...entry, reportId, uploadedCount: integer(uploadedCount, 0, entry.count) ?? 0 }]
      : [entry];
  });
}

export function readDiagnostics(now = Date.now()): DiagnosticEntry[] {
  return readLocalEntries(now, false);
}

function writeDiagnostics(entries: LocalEntry[]): void {
  memory = entries;
  try {
    if (entries.length) window.localStorage.setItem(DIAGNOSTICS_KEY, JSON.stringify(entries));
    else window.localStorage.removeItem(DIAGNOSTICS_KEY);
    usingMemory = false;
  } catch { usingMemory = true; }
  window.dispatchEvent(new Event(DIAGNOSTICS_CHANGED));
}

export function diagnosticsUploadEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  if (uploadPreference !== undefined) return uploadPreference;
  try { return window.localStorage.getItem(DIAGNOSTICS_UPLOAD_KEY) !== 'off'; }
  catch { return false; }
}

export function setDiagnosticsUploadEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DIAGNOSTICS_UPLOAD_KEY, enabled ? 'on' : 'off');
    uploadPreference = undefined;
  }
  catch { uploadPreference = enabled; }
  if (enabled) resumeDiagnosticUploads();
  else writeDiagnostics(readDiagnostics());
}

function newReportId(): string | undefined {
  if (!diagnosticsUploadEnabled() || typeof crypto === 'undefined') return;
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function resumeDiagnosticUploads(): void {
  if (!diagnosticsUploadEnabled() || uploadTimer !== undefined || uploading) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  uploadTimer = setTimeout(() => {
    uploadTimer = undefined;
    void uploadDiagnostics();
  }, Math.max(3_000, nextUploadAt - Date.now()));
}

async function uploadDiagnostics(): Promise<void> {
  if (!diagnosticsUploadEnabled() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  const batch = readLocalEntries()
    .filter((entry) => entry.reportId && entry.count > (entry.uploadedCount ?? 0))
    .slice(0, DIAGNOSTICS_BATCH_LIMIT)
    .flatMap((entry) => {
      const chunk = entry.asset?.match(/(?:^|[-/.])([a-f\d]{8,32})\.js$/i)?.[1];
      const report = parseDiagnosticReport({ ...entry, id: entry.reportId, chunk });
      return report ? [report] : [];
    });
  if (!batch.length) return;

  uploading = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    // 同站匿名发送。使用原生 fetch，避免上报接口自身失败触发新的诊断。
    const response = await fetch('/api/diagnostics', {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: batch }),
      keepalive: true,
      signal: controller.signal,
    });
    if (response.status !== 204 && ![400, 413, 415].includes(response.status)) {
      const wait = Number(response.headers.get('Retry-After'));
      if (Number.isFinite(wait) && wait > 0) retryDelay = Math.max(retryDelay, Math.min(wait * 1000, 300_000));
      throw new Error('Diagnostic upload failed');
    }
    const sent = new Map(batch.map((entry) => [entry.id, entry.count]));
    writeDiagnostics(readLocalEntries().map((entry) => {
      const count = entry.reportId ? sent.get(entry.reportId) : undefined;
      return count === undefined ? entry : { ...entry, uploadedCount: Math.max(entry.uploadedCount ?? 0, count) };
    }));
    retryDelay = 5_000;
    nextUploadAt = Date.now() + 5_000;
  } catch {
    nextUploadAt = Date.now() + retryDelay;
    retryDelay = Math.min(retryDelay * 2, 300_000);
  } finally {
    clearTimeout(timeout);
    uploading = false;
    if (readLocalEntries().some((entry) => entry.reportId && entry.count > (entry.uploadedCount ?? 0))) {
      resumeDiagnosticUploads();
    }
  }
}

function pageOf(pathname: string): DiagnosticEntry['page'] {
  const first = pathname.split('/')[1];
  return oneOf(PAGES, `/${first ?? ''}`) ?? 'other';
}

function currentBuild(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const layout = document.querySelector<HTMLScriptElement>('script[src*="/_next/static/chunks/app/layout-"]');
  return layout ? localChunk(layout.src)?.match(/\/layout-([a-f\d]{8,32})\.js$/i)?.[1] : undefined;
}

export function recordDiagnostic(kind: DiagnosticKind, context: DiagnosticContext = {}): void {
  if (typeof window === 'undefined') return;
  try {
    const at = Date.now();
    const entry = { kind, page: pageOf(window.location.pathname), ...safeContext({ ...context, build: currentBuild() }) };
    const previous = readLocalEntries(at);
    const last = previous.at(-1);
    const enabled = diagnosticsUploadEnabled();
    if (last) {
      const { at: lastAt, firstAt, count, reportId, uploadedCount, ...same } = last;
      if ((!enabled || reportId) && at >= lastAt && at - lastAt <= MERGE_WINDOW_MS &&
        JSON.stringify(same) === JSON.stringify(entry)) {
        previous[previous.length - 1] = {
          ...entry, at, firstAt, count: Math.min(count + 1, 9999), reportId: enabled ? reportId : undefined, uploadedCount,
        };
        writeDiagnostics(previous);
        resumeDiagnosticUploads();
        return;
      }
    }
    previous.push({ ...entry, at, firstAt: at, count: 1, reportId: newReportId() });
    writeDiagnostics(previous.slice(-DIAGNOSTICS_LIMIT));
    resumeDiagnosticUploads();
  } catch { /* 诊断失败不影响当前功能 */ }
}

export function clearDiagnostics(): void {
  clearTimeout(uploadTimer);
  uploadTimer = undefined;
  nextUploadAt = 0;
  retryDelay = 5_000;
  writeDiagnostics([]);
}

export function diagnosticReason(error: unknown): NonNullable<DiagnosticEntry['reason']> {
  if (!(error instanceof Error)) return 'unknown';
  const name = error.name;
  const message = typeof error.message === 'string' ? error.message.slice(0, 500) : '';
  if (name === 'TimeoutError' || /time.?out|超时/i.test(message)) return 'timeout';
  if (name === 'QuotaExceededError' || /quota|存储空间/i.test(message)) return 'storage';
  if (/decode|解码/i.test(message)) return 'decode';
  if (name === 'NotSupportedError') return 'unsupported';
  if (/fetch|network|http \d{3}|网络/i.test(message)) return 'network';
  if (name === 'TypeError') return 'type';
  if (name === 'ReferenceError') return 'reference';
  if (name === 'SyntaxError') return 'syntax';
  return 'unknown';
}

function localChunk(url: string): string | undefined {
  try {
    const parsed = new URL(url, window.location.origin);
    const path = parsed.pathname;
    return parsed.origin === window.location.origin && path.length <= 180 && CHUNK.test(path) ? path : undefined;
  } catch { return undefined; }
}

export function recordRuntimeDiagnostic(
  kind: 'page-render' | 'root-render' | 'runtime-error' | 'promise-error',
  error: unknown,
  details: Pick<DiagnosticContext, 'digest' | 'line' | 'column'> & { filename?: string } = {},
): void {
  if (typeof window === 'undefined' || (error instanceof Error && error.name === 'AbortError')) return;
  const frame = error instanceof Error
    ? error.stack?.match(/(https?:\/\/[^\s)]+?\/_next\/static\/chunks\/[a-z0-9_./-]+\.js):(\d+):(\d+)/i)
    : undefined;
  const asset = localChunk(details.filename || '') ?? (frame ? localChunk(frame[1]) : undefined);
  recordDiagnostic(kind, {
    reason: diagnosticReason(error), digest: details.digest, asset,
    line: asset ? (details.line || (frame ? Number(frame[2]) : undefined)) : undefined,
    column: asset ? (details.column || (frame ? Number(frame[3]) : undefined)) : undefined,
  });
}

export function recordAssetDiagnostic(url: string): void {
  const asset = localChunk(url);
  if (asset) recordDiagnostic('asset-error', { asset });
}

export function recordApiDiagnostic(kind: 'api-network' | 'api-response' | 'api-json', url: string, status?: number): void {
  if (!url.startsWith('/api/')) return;
  const group = url.split(/[/?#]/)[2];
  if (group === 'diagnostics' || (group === 'admin' && url.startsWith('/api/admin/diagnostics'))) return;
  recordDiagnostic(kind, { api: oneOf(API_GROUPS, group) ?? 'other', status });
}

export function serializeDiagnostics(note?: string, now = new Date()): string {
  return JSON.stringify({
    format: 'LibreTV-Diagnostics',
    schema: 1,
    exportedAt: now.toISOString(),
    version: process.env.APP_VERSION,
    build: currentBuild(),
    note: note?.trim().slice(0, 500) || undefined,
    entries: readDiagnostics(now.valueOf()),
  }, null, 2);
}

export function exportDiagnostics(note?: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const now = new Date();
    const url = URL.createObjectURL(new Blob([serializeDiagnostics(note, now)], { type: 'application/json' }));
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = `LibreTV-diagnostics-${now.toISOString().replace(/[:.]/g, '-')}.json`;
      document.body.append(link);
      try { link.click(); } finally { link.remove(); }
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return true;
  } catch { return false; }
}
