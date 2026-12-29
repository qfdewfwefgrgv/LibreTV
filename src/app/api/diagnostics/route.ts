import { NextResponse } from 'next/server';
import { DIAGNOSTICS_BATCH_LIMIT, parseDiagnosticReport, type DiagnosticReport } from '@/lib/diagnostic-log';
import { saveDiagnosticReports } from '@/lib/diagnostic-reports-db';
import { enforceDosGuard } from '@/lib/dos-guard';
import { isCrossSiteWrite } from '@/lib/session-attach';

export const runtime = 'nodejs';

const MAX_BODY_BYTES = 8_192;
const headers = { 'Cache-Control': 'no-store' };

function sameOrigin(req: Request): boolean {
  if (isCrossSiteWrite(req)) return false;
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const url = new URL(origin);
    const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
      req.headers.get('host') || new URL(req.url).host;
    const protocol = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    return url.host === host.toLowerCase() && (!protocol || url.protocol === protocol + ':');
  } catch { return false; }
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return new NextResponse(null, { status: 403, headers });
  if (req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return new NextResponse(null, { status: 415, headers });
  }
  const denied = enforceDosGuard(req, 'general');
  if (denied) return denied;
  if (Number(req.headers.get('content-length')) > MAX_BODY_BYTES) {
    return new NextResponse(null, { status: 413, headers });
  }
  if (!req.body) return new NextResponse(null, { status: 400, headers });

  const reader = req.body.getReader();
  const buffer = new Uint8Array(MAX_BODY_BYTES);
  let length = 0;
  const entries: DiagnosticReport[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return new NextResponse(null, { status: 413, headers });
      }
      buffer.set(value, length);
      length += value.byteLength;
    }
    const raw: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)))?.entries;
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > DIAGNOSTICS_BATCH_LIMIT) {
      return new NextResponse(null, { status: 400, headers });
    }
    const now = Date.now();
    for (const item of raw) {
      const entry = parseDiagnosticReport(item, now);
      if (!entry) return new NextResponse(null, { status: 400, headers });
      entries.push(entry);
    }
  } catch {
    return new NextResponse(null, { status: 400, headers });
  }

  try {
    saveDiagnosticReports(entries);
    return new NextResponse(null, { status: 204, headers });
  } catch {
    return new NextResponse(null, { status: 503, headers: { ...headers, 'Retry-After': '30' } });
  }
}
