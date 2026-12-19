'use client';

import { useCallback, useEffect, useState } from 'react';
import { Drawer } from './drawer';
import { Icon } from './icon';
import { useToast } from './toast';
import {
  DOWNLOADED_FILES_CHANGED_EVENT,
  clearDownloadedFiles,
  listDownloadedFiles,
  removeDownloadedFile,
  type DownloadedFileEntry,
} from '@/lib/db';

/**
 * 「我的 → 已下载文件」：应用（WebView）里下载完成的视频无法触发系统下载，
 * 整包 Blob 存在 IndexedDB，这里提供播放 / 导出到设备 / 删除。
 * 手机·电脑浏览器里下载走系统下载目录，本列表通常为空，空态会说明去向。
 */
export function DownloadedFilesDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const [files, setFiles] = useState<DownloadedFileEntry[]>([]);
  const [playing, setPlaying] = useState<{ url: string; title: string } | null>(null);

  const refresh = useCallback(() => {
    void listDownloadedFiles().then(setFiles);
  }, []);

  useEffect(() => {
    if (!open) return;
    refresh();
    window.addEventListener(DOWNLOADED_FILES_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(DOWNLOADED_FILES_CHANGED_EVENT, refresh);
  }, [open, refresh]);

  const closePlayer = useCallback(() => {
    setPlaying((cur) => {
      if (cur) URL.revokeObjectURL(cur.url);
      return null;
    });
  }, []);

  // 抽屉关闭时一并收掉播放器，避免后台继续出声
  useEffect(() => {
    if (!open) closePlayer();
  }, [open, closePlayer]);

  const onPlay = (f: DownloadedFileEntry) => {
    closePlayer();
    setPlaying({ url: URL.createObjectURL(f.blob), title: f.title });
  };

  /** 导出到设备：浏览器环境走系统下载；应用 WebView 不支持时给出提示 */
  const onExport = (f: DownloadedFileEntry) => {
    const url = URL.createObjectURL(f.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = f.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    toast(`《${f.title}》已交给系统下载，请在浏览器下载记录中查看`, 'success');
  };

  const onDelete = async (f: DownloadedFileEntry) => {
    await removeDownloadedFile(f.id);
    toast(`《${f.title}》已删除`, 'info');
  };

  const onClear = async () => {
    if (files.length === 0) return;
    if (!window.confirm(`确定删除全部 ${files.length} 个已下载文件？删除后不可恢复。`)) return;
    await clearDownloadedFiles();
    toast('已清空已下载文件', 'info');
  };

  const totalBytes = files.reduce((s, f) => s + (f.bytes || 0), 0);
  const totalText =
    totalBytes >= 1073741824
      ? `${(totalBytes / 1073741824).toFixed(2)} GB`
      : `${(totalBytes / 1048576).toFixed(1)} MB`;

  return (
    <>
      <Drawer open={open} onClose={onClose} title="已下载文件" width="max-w-lg">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-faint">
              共 {files.length} 个文件 · 占用 {totalText}（保存在本机应用内）
            </p>
            {files.length > 0 && (
              <button
                type="button"
                className="shrink-0 rounded bg-chip px-2 py-1 text-xs text-danger transition-colors hover:bg-hover"
                onClick={() => void onClear()}
              >
                清空
              </button>
            )}
          </div>
          {files.length === 0 && (
            <div className="py-10 text-center text-sm text-faint">
              暂无已下载文件。
              <br />
              在应用里点「下载本集」，完成后会出现在这里；手机/电脑浏览器下载的文件在浏览器下载目录中。
            </div>
          )}
          {files.map((f) => (
            <div key={f.id} className="card p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm text-content">{f.title}</p>
                  <p className="text-xs text-faint">
                    {(f.bytes / 1048576).toFixed(1)} MB · {new Date(f.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    className="rounded bg-chip px-2 py-1 text-xs text-content transition-colors hover:bg-hover"
                    onClick={() => onPlay(f)}
                  >
                    播放
                  </button>
                  <button
                    type="button"
                    className="rounded bg-chip px-2 py-1 text-xs text-content transition-colors hover:bg-hover"
                    onClick={() => onExport(f)}
                  >
                    导出
                  </button>
                  <button
                    type="button"
                    aria-label={`删除 ${f.title}`}
                    className="rounded bg-chip p-1.5 text-content transition-colors hover:bg-hover"
                    onClick={() => void onDelete(f)}
                  >
                    <Icon name="close" className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Drawer>

      {/* 应用内播放器：覆盖在抽屉之上 */}
      {playing && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4"
          onClick={closePlayer}
        >
          <div className="w-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="min-w-0 truncate text-sm text-white">{playing.title}</p>
              <button
                type="button"
                className="shrink-0 rounded bg-white/10 px-3 py-1 text-xs text-white transition-colors hover:bg-white/20"
                onClick={closePlayer}
              >
                关闭
              </button>
            </div>
            <video
              src={playing.url}
              controls
              autoPlay
              playsInline
              className="max-h-[70vh] w-full rounded-lg bg-black"
            />
          </div>
        </div>
      )}
    </>
  );
}
