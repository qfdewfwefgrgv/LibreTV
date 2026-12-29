export const DIAGNOSTICS_KEY = 'libretv:diagnostics:v1';
export const DIAGNOSTICS_CHANGED = 'libretv:diagnostics-changed';
export const DIAGNOSTICS_LIMIT = 80;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MERGE_WINDOW_MS = 10_000;
const MAX_STORAGE_CHARS = 64_000;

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
  'manual-broken': '手动记录 · 功能无法使用',
  'manual-unexpected': '手动记录 · 操作结果异常',
  'manual-slow': '手动记录 · 响应缓慢',
} as const;

type DiagnosticKind = keyof typeof diagnosticLabels;
const PAGES = ['/', '/watch', '/downloads', '/live', '/platform-live', '/login', '/client',
  '/map', '/space', '/game', '/comic', '/music', '/ai', '/memory', '/github', '/admin', '/diagnostics', 'other'] as const;
const FEATURES = ['search', 'playback', 'download', 'sync', 'login', 'live', 'other'] as const;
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

let memory: DiagnosticEntry[] = [];
let usingMemory = false;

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
  const at = integer(input.at, now - MAX_AGE_MS, now + 60_000);
  const firstAt = at === undefined ? undefined : integer(input.firstAt, 0, at);
  const count = integer(input.count, 1, 9999);
  if (!kind || !page || at === undefined || firstAt === undefined || count === undefined) return null;
  return { kind, page, at, firstAt, count, ...safeContext(input) };
}

export function readDiagnostics(now = Date.now()): DiagnosticEntry[] {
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
    return entry ? [entry] : [];
  });
}

function writeDiagnostics(entries: DiagnosticEntry[]): void {
  memory = entries;
  try {
    if (entries.length) window.localStorage.setItem(DIAGNOSTICS_KEY, JSON.stringify(entries));
    else window.localStorage.removeItem(DIAGNOSTICS_KEY);
    usingMemory = false;
  } catch { usingMemory = true; }
  window.dispatchEvent(new Event(DIAGNOSTICS_CHANGED));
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
    const previous = readDiagnostics(at);
    const last = previous.at(-1);
    if (last) {
      const { at: lastAt, firstAt, count, ...same } = last;
      if (at >= lastAt && at - lastAt <= MERGE_WINDOW_MS && JSON.stringify(same) === JSON.stringify(entry)) {
        previous[previous.length - 1] = { ...entry, at, firstAt, count: Math.min(count + 1, 9999) };
        writeDiagnostics(previous);
        return;
      }
    }
    previous.push({ ...entry, at, firstAt: at, count: 1 });
    writeDiagnostics(previous.slice(-DIAGNOSTICS_LIMIT));
  } catch { /* 诊断失败不影响当前功能 */ }
}

export function clearDiagnostics(): void {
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
