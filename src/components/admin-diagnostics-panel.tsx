'use client';

import { useState } from 'react';
import { diagnosticLabels } from '@/lib/diagnostic-log';
import type { ReceivedDiagnostic } from '@/lib/diagnostic-reports-db';

export function AdminDiagnosticsPanel() {
  const [entries, setEntries] = useState<ReceivedDiagnostic[]>();
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');

  async function load() {
    setState('loading');
    try {
      const response = await fetch('/api/admin/diagnostics', { cache: 'no-store' });
      if (!response.ok) throw new Error('Unable to load diagnostics');
      const data = await response.json() as { entries: ReceivedDiagnostic[] };
      setEntries(data.entries);
      setState('idle');
    } catch {
      setState('failed');
    }
  }

  return (
    <details className="card p-4" onToggle={(event) => {
      if (event.currentTarget.open && !entries && state === 'idle') void load();
    }}>
      <summary className="cursor-pointer font-semibold text-content">诊断上报</summary>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost btn-sm" disabled={state === 'loading'} onClick={() => void load()}>刷新</button>
        {!!entries?.length && <a className="btn-ghost btn-sm" href="/api/admin/diagnostics?download=1">导出全部 JSON</a>}
        <p role="status" className="text-xs text-muted">
          {state === 'loading' ? '正在读取…' : state === 'failed' ? '读取失败，请刷新重试。'
            : entries ? '近 7 天，最多保留 1000 条。这里显示最新 50 条。' : ''}
        </p>
      </div>
      {entries?.length === 0 && <p className="mt-2 text-sm text-muted">暂无上报。</p>}
      {!!entries?.length && (
        <ul className="mt-2 divide-y divide-line">
          {entries.slice(0, 50).map((entry) => (
            <li key={entry.id} className="py-2">
              <p className="text-sm text-content">
                {diagnosticLabels[entry.kind]}{entry.count > 1 ? ' ×' + entry.count : ''}
              </p>
              <p className="mt-0.5 break-words text-xs text-muted">
                {[
                  new Date(entry.at).toLocaleString(), entry.page, entry.feature, entry.api, entry.reason,
                  entry.status === undefined ? undefined : 'HTTP ' + entry.status,
                  entry.build && '构建 ' + entry.build,
                  entry.chunk && '脚本 ' + [entry.chunk, entry.line, entry.column].filter(Boolean).join(':'),
                ].filter(Boolean).join(' · ')}
              </p>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
