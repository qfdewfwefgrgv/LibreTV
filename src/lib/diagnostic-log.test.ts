import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  clearDiagnostics, DIAGNOSTICS_KEY, DIAGNOSTICS_LIMIT, readDiagnostics, recordApiDiagnostic,
  recordDiagnostic, recordRuntimeDiagnostic,
} from './diagnostic-log';

const now = new Date('2026-05-01T12:00:00Z');
const data = new Map<string, string>();
const localStorage = {
  getItem: (key: string) => data.get(key) ?? null,
  removeItem: (key: string) => data.delete(key),
  setItem: (key: string, value: string) => { data.set(key, value); },
};

beforeEach(() => {
  data.clear();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    localStorage,
    location: { origin: 'https://tv.example', pathname: '/watch/hidden-title', search: '?token=hidden-secret' },
  }));
  clearDiagnostics();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps allowlisted diagnostics and drops URLs, messages, search terms and untrusted digest fields', () => {
  recordApiDiagnostic('api-response', '/api/detail?id=hidden-title&token=hidden-secret', 502);
  const error = new TypeError('Failed to fetch https://private.test/?token=hidden-secret');
  error.stack += '\n    at load (https://tv.example/_next/static/chunks/app/watch/page-1234.js:70:4)';
  recordRuntimeDiagnostic('page-render', error, { digest: 'hidden-secret' });
  recordRuntimeDiagnostic('promise-error', new DOMException('Cancelled', 'AbortError'));
  recordRuntimeDiagnostic('runtime-error', new Error('Hidden message'), {
    filename: 'https://other.example/_next/static/chunks/forged.js?token=hidden-secret', line: 2, column: 1,
  });

  const rows = readDiagnostics();
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatchObject({ kind: 'api-response', page: '/watch', api: 'detail', status: 502 });
  expect(rows[1]).toMatchObject({ reason: 'network', asset: '/_next/static/chunks/app/watch/page-1234.js', line: 70, column: 4 });
  expect(rows[2].asset).toBeUndefined();
  expect(data.get(DIAGNOSTICS_KEY)).not.toMatch(/hidden-|private\.test|Hidden message|other\.example/);
});

it('coalesces bursts, bounds storage, expires entries and can reset the log', () => {
  recordDiagnostic('playback-stall', { feature: 'playback' });
  vi.advanceTimersByTime(1000);
  recordDiagnostic('playback-stall', { feature: 'playback' });
  expect(readDiagnostics()).toEqual([expect.objectContaining({ count: 2, firstAt: now.getTime() })]);

  for (let i = 1; i <= DIAGNOSTICS_LIMIT + 5; i++) {
    recordDiagnostic('search-partial', { feature: 'search', affected: i });
  }
  expect(readDiagnostics()).toHaveLength(DIAGNOSTICS_LIMIT);
  expect(readDiagnostics()[0].affected).toBe(6);
  expect(readDiagnostics(Date.now() + 8 * 24 * 60 * 60 * 1000)).toEqual([]);
  clearDiagnostics();
  expect(readDiagnostics()).toEqual([]);
});

it('keeps a usable session log when persistent storage is full', () => {
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
  recordDiagnostic('download-error', { feature: 'download', reason: 'storage' });
  expect(readDiagnostics()).toMatchObject([{ kind: 'download-error', reason: 'storage' }]);
  clearDiagnostics();
  expect(readDiagnostics()).toEqual([]);
});
