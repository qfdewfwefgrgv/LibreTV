import { getAccountDb } from './account-db';
import { DIAGNOSTICS_MAX_AGE_MS, type DiagnosticReport } from './diagnostic-log';

export const SERVER_DIAGNOSTICS_LIMIT = 1000;

export type ReceivedDiagnostic = DiagnosticReport & { receivedAt: number };

export function saveDiagnosticReports(entries: DiagnosticReport[], now = Date.now()): void {
  const db = getAccountDb();
  const insert = db.prepare(
    'INSERT INTO diagnostic_reports (id, received_at, count, report) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(id) DO UPDATE SET received_at = excluded.received_at, count = excluded.count, report = excluded.report ' +
    'WHERE excluded.count > diagnostic_reports.count',
  );
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM diagnostic_reports WHERE received_at < ?').run(now - DIAGNOSTICS_MAX_AGE_MS);
    for (const entry of entries) insert.run(entry.id, now, entry.count, JSON.stringify(entry));
    db.prepare(
      'DELETE FROM diagnostic_reports WHERE id IN (' +
      'SELECT id FROM diagnostic_reports ORDER BY received_at DESC, id DESC LIMIT -1 OFFSET ?)',
    ).run(SERVER_DIAGNOSTICS_LIMIT);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function listDiagnosticReports(now = Date.now()): ReceivedDiagnostic[] {
  const db = getAccountDb();
  db.prepare('DELETE FROM diagnostic_reports WHERE received_at < ?').run(now - DIAGNOSTICS_MAX_AGE_MS);
  const rows = db.prepare('SELECT received_at, report FROM diagnostic_reports ORDER BY received_at DESC, id DESC')
    .all() as { received_at: number; report: string }[];
  return rows.map((row) => ({ ...JSON.parse(row.report) as DiagnosticReport, receivedAt: row.received_at }));
}
