import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { closeAccountDb, getAccountDb, updateUserRole } from '@/lib/account-db';
import { SESSION_COOKIE, signSessionFor } from '@/lib/auth';
import { registerUser } from '@/lib/users';
import { DIAGNOSTICS_MAX_AGE_MS } from '@/lib/diagnostic-log';
import { listDiagnosticReports, saveDiagnosticReports } from '@/lib/diagnostic-reports-db';
import { GET } from '../admin/diagnostics/route';
import { POST } from './route';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-diagnostics-'));
process.env.DATA_DIR = dir;

afterAll(() => {
  closeAccountDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

const now = Date.now();
const entry = {
  id: 'a'.repeat(32), at: now, firstAt: now, kind: 'playback-error', page: '/watch', count: 1,
} as const;

function submit(body: string, headers?: HeadersInit) {
  return POST(new Request('http://localhost/api/diagnostics', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body,
  }));
}

it('accepts anonymous structured reports, redacts raw data, and upserts retries', async () => {
  const payload = JSON.stringify({ note: 'private', entries: [{ ...entry, asset: '/_next/static/chunks/private.js',
    chunk: 'private', line: 3, digest: 'private', note: 'private', sourceUrl: 'private' }] });
  expect((await submit(payload)).status).toBe(204);
  expect((await submit(JSON.stringify({ entries: [{ ...entry, count: 3 }] }))).status).toBe(204);
  expect((await submit(payload)).status).toBe(204);
  const rows = listDiagnosticReports();
  expect(rows).toEqual([expect.objectContaining({ ...entry, count: 3 })]);
  expect(JSON.stringify(rows)).not.toContain('private');
  const stored = getAccountDb().prepare('SELECT report FROM diagnostic_reports').all();
  expect(JSON.stringify(stored)).not.toMatch(/private|asset|note|sourceUrl/);
});

it('rejects foreign origins, malformed entries and oversized streams', async () => {
  const payload = JSON.stringify({ entries: [{ ...entry, id: 'b'.repeat(32) }] });
  expect((await submit(payload, { origin: 'https://elsewhere.test' })).status).toBe(403);
  expect((await submit(payload, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  expect((await submit(payload, { 'content-type': 'text/plain' })).status).toBe(415);
  expect((await submit(JSON.stringify({ entries: [{ ...entry, page: '/watch/private' }] }))).status).toBe(400);
  expect((await submit(' '.repeat(8193))).status).toBe(413);
});

it('limits reads to stored admins and developers and expires old reports', async () => {
  const url = 'http://localhost/api/admin/diagnostics?download=1';
  const { user } = registerUser('diagnostic-admin', 'dev-password');
  const token = signSessionFor({ sub: user!.id, username: user!.username, role: 'admin' }).token;
  const read = () => GET(new Request(url, { headers: { cookie: SESSION_COOKIE + '=' + token } }));
  expect((await GET(new Request(url))).status).toBe(401);
  expect((await read()).status).toBe(403);
  updateUserRole(user!.id, 'developer');
  saveDiagnosticReports([{ ...entry, id: 'c'.repeat(32) }], now - DIAGNOSTICS_MAX_AGE_MS - 1000);
  const response = await read();
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  expect(response.headers.get('Content-Disposition')).toContain('attachment');
  const { entries } = await response.json();
  expect(entries).toHaveLength(1);
  expect(entries[0].id).toBe(entry.id);
});
