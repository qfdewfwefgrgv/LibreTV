import { NextResponse } from 'next/server';
import { sessionIdentityFromRequest } from '@/lib/auth';
import { listDiagnosticReports } from '@/lib/diagnostic-reports-db';
import { findById } from '@/lib/users';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const identity = sessionIdentityFromRequest(req);
  if (!identity) return NextResponse.json({ success: false }, { status: 401, headers });
  const role = identity.role === 'guest' ? undefined : findById(identity.sub)?.role;
  if (role !== 'admin' && role !== 'developer') {
    return NextResponse.json({ success: false }, { status: 403, headers });
  }
  const download = new URL(req.url).searchParams.get('download') === '1';
  return NextResponse.json({ success: true, entries: listDiagnosticReports() }, {
    headers: download ? { ...headers, 'Content-Disposition': 'attachment; filename="LibreTV-server-diagnostics.json"' } : headers,
  });
}
