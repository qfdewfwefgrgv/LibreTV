'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { copyToClipboard } from '@/lib/clipboard';
import {
  clearDiagnostics, DIAGNOSTICS_CHANGED, DIAGNOSTICS_KEY, diagnosticLabels,
  DIAGNOSTICS_UPLOAD_KEY, diagnosticsUploadEnabled, exportDiagnostics, readDiagnostics, recordDiagnostic,
  serializeDiagnostics, setDiagnosticsUploadEnabled, type DiagnosticEntry,
} from '@/lib/diagnostic-log';

const FEATURES = {
  search: '搜索', playback: '播放与换源', download: '下载', sync: '账号同步',
  login: '登录', live: '直播', game: '游戏', other: '其他',
} as const;

const ISSUE_TYPES = ['manual-broken', 'manual-unexpected', 'manual-slow'] as const;

export default function DiagnosticsPage() {
  const [entries, setEntries] = useState<DiagnosticEntry[]>([]);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState('');
  const [autoUpload, setAutoUpload] = useState<boolean | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setEntries(readDiagnostics().reverse());
      setAutoUpload(diagnosticsUploadEnabled());
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === DIAGNOSTICS_KEY || event.key === DIAGNOSTICS_UPLOAD_KEY || event.key === null) refresh();
    };
    refresh();
    window.addEventListener(DIAGNOSTICS_CHANGED, refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(DIAGNOSTICS_CHANGED, refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  function download() {
    setMessage(exportDiagnostics(noteRef.current?.value) ? '诊断报告已交给浏览器下载。可以把这个 JSON 文件发到对话里。' : '未能导出报告，请重试。');
  }

  async function copyReport() {
    const copied = await copyToClipboard(serializeDiagnostics(noteRef.current?.value));
    setMessage(copied ? '已复制诊断报告，可以直接粘贴到对话里。' : '复制失败，请使用导出。');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const chosenFeature = form.get('feature');
    const feature = typeof chosenFeature === 'string' && Object.hasOwn(FEATURES, chosenFeature)
      ? chosenFeature as keyof typeof FEATURES : 'other';
    const issue = ISSUE_TYPES.find((kind) => kind === form.get('issue')) ?? 'manual-broken';
    recordDiagnostic(issue, { feature });
    if ((event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'export') download();
    else setMessage(diagnosticsUploadEnabled() ? '问题已记录，将在后台自动上报。' : '问题已记录到本机。');
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-2xl px-4 py-6 pb-28 md:pb-10">
      <Link href="/" className="btn-ghost btn-sm">返回首页</Link>
      <h1 className="mt-4 text-xl font-semibold text-content">诊断日志</h1>
      <p className="mt-1 text-sm text-muted">
        本机最多保留最近 7 天的 80 条日志。
      </p>

      <section className="card mt-5 p-4" aria-label="自动上报">
        <label className="flex items-center justify-between gap-3 font-semibold text-content">
          自动上报诊断
          <input type="checkbox" checked={autoUpload === true} disabled={autoUpload === null}
            onChange={(event) => {
              setDiagnosticsUploadEnabled(event.target.checked);
              setAutoUpload(event.target.checked);
            }} />
        </label>
        <p className="mt-2 text-sm text-muted">
          开启后，检测到的错误和你主动标记的问题会在后台发送到本站，仅管理员和开发者可查看。
          上报包含功能、错误类别及版本等诊断信息。复现步骤仅随本地导出或复制。
        </p>
      </section>

      <section className="card mt-5 p-4" aria-label="记录功能异常">
        <h2 className="font-semibold text-content">记录功能异常</h2>
        <form className="mt-3 space-y-3" onSubmit={submit}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-muted">
              功能
              <select name="feature" defaultValue="other" className="mt-1 block w-full rounded-md border border-line bg-surface p-2 text-content">
                {Object.entries(FEATURES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="text-sm text-muted">
              问题
              <select name="issue" defaultValue="manual-broken" className="mt-1 block w-full rounded-md border border-line bg-surface p-2 text-content">
                {ISSUE_TYPES.map((kind) => <option key={kind} value={kind}>{diagnosticLabels[kind].slice(7)}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-sm text-muted">
            复现步骤（可选，随本地导出或复制）
            <textarea className="mt-1 block w-full rounded-md border border-line bg-surface p-2 text-content"
              placeholder="点了哪里、预期结果和实际结果。请勿填写账号密码、验证码或含令牌的链接。"
              maxLength={500} rows={3} ref={noteRef} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn-primary btn-sm">记录问题</button>
            <button type="submit" value="export" className="btn-ghost btn-sm">记录并导出</button>
            <button type="button" className="btn-ghost btn-sm" onClick={download} disabled={!entries.length}>导出已有日志</button>
            <button type="button" className="btn-ghost btn-sm" onClick={() => void copyReport()} disabled={!entries.length}>复制报告</button>
          </div>
          <p role="status" className="text-xs text-muted">{message}</p>
        </form>
      </section>

      <section className="card mt-4 p-4" aria-label="最近日志">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold text-content">最近日志</h2>
          <button type="button" className="btn-ghost btn-sm" disabled={!entries.length}
            onClick={() => setConfirmClear(true)}>清空日志</button>
        </div>
        {entries.length === 0 ? <p className="mt-3 text-sm text-muted">暂无诊断记录。</p> : (
          <ul className="mt-3 divide-y divide-line">
            {entries.map((entry, index) => (
              <li className="py-2" key={`${entry.at}-${entry.kind}-${index}`}>
                <p className="text-sm text-content">{diagnosticLabels[entry.kind]}{entry.count > 1 && ` ×${entry.count}`}</p>
                <p className="mt-0.5 text-xs text-muted">
                  <time dateTime={new Date(entry.at).toISOString()}>{new Date(entry.at).toLocaleString()}</time>
                  {' · '}{entry.feature ? FEATURES[entry.feature] : entry.page === 'other' ? '其他页面' : entry.page}
                  {entry.status !== undefined && (entry.status === 0 ? ' · 未收到响应' : ` · HTTP ${entry.status}`)}
                  {entry.affected !== undefined && ` · ${entry.affected} 个片源`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog open={confirmClear} danger title="清空本机诊断日志？" confirmLabel="清空"
        onCancel={() => setConfirmClear(false)} onConfirm={() => {
          clearDiagnostics();
          setConfirmClear(false);
          setMessage('本机诊断日志已清空。');
        }} />
    </main>
  );
}
