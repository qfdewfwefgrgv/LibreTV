'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { Header } from '@/components/header';
import { SiteFooter } from '@/components/site-footer';
import { useToast } from '@/components/toast';
import {
  clearDownloadedFiles,
  getDownloadedFileBlob,
  listDownloadedFiles,
  removeDownloadedFile,
} from '@/lib/db';

export default function DownloadsPage() {
  const { toast } = useToast();
  const files = useLiveQuery(() => listDownloadedFiles(), []);
  const [player, setPlayer] = useState<{ url: string; title: string } | null>(null);

  useEffect(
    () => () => {
      if (player) URL.revokeObjectURL(player.url);
    },
    [player]
  );

  const play = async (id: string, title: string) => {
    try {
      const blob = await getDownloadedFileBlob(id);
      if (!blob) {
        toast('文件数据不完整或已被清理，请重新下载', 'error');
        return;
      }
      setPlayer({ url: URL.createObjectURL(blob), title });
    } catch (error) {
      toast(`读取片库文件失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  };

  const remove = async (id: string, title: string) => {
    await removeDownloadedFile(id);
    toast(`《${title}》已从片库删除`, 'info');
  };

  const clear = async () => {
    if (!files?.length || !window.confirm(`确定删除全部 ${files.length} 个已下载文件？此操作不可恢复。`)) return;
    await clearDownloadedFiles();
    toast('已清空片库', 'info');
  };

  const totalBytes = files?.reduce((total, file) => total + file.bytes, 0) ?? 0;

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-6">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h1 className="text-xl font-semibold text-content">我的下载</h1>
            <p className="text-xs text-faint mt-1">
              应用内文件仅保存在本机；清除应用数据会一并删除。
            </p>
          </div>
          <Link href="/" className="btn-ghost btn-sm shrink-0">
            返回首页
          </Link>
        </div>

        {files === undefined ? (
          <p className="py-12 text-center text-sm text-faint">正在读取本地片库…</p>
        ) : files.length === 0 ? (
          <div className="card p-8 text-center space-y-3">
            <p className="text-sm text-content">片库里还没有下载文件</p>
            <p className="text-xs text-faint">在 LibreTV 应用的播放页点击「下载本集」，完成后会保存在这里。</p>
            <Link href="/" className="btn-primary btn-sm inline-flex">去首页找片</Link>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 text-xs text-faint">
              <span>{files.length} 个文件 · 共 {(totalBytes / 1024 ** 3).toFixed(2)} GB</span>
              <button type="button" className="text-danger hover:underline" onClick={() => void clear()}>
                清空
              </button>
            </div>
            {files.map((file) => (
              <article key={file.id} className="card p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-medium text-content truncate">{file.title}</h2>
                  <p className="text-xs text-faint mt-1">
                    {file.filename} · {(file.bytes / 1024 ** 2).toFixed(1)} MB ·{' '}
                    {new Date(file.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button type="button" className="btn-primary btn-sm" onClick={() => void play(file.id, file.title)}>
                    播放
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm text-danger"
                    aria-label={`删除 ${file.title}`}
                    onClick={() => void remove(file.id, file.title)}
                  >
                    删除
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
      <SiteFooter />
      {player && (
        <div className="fixed inset-0 z-[100] bg-black/90 p-4 flex items-center justify-center" onClick={() => setPlayer(null)}>
          <div className="w-full max-w-4xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 mb-2">
              <p className="text-sm text-white truncate">{player.title}</p>
              <button type="button" className="text-sm text-white" onClick={() => setPlayer(null)}>
                关闭
              </button>
            </div>
            <video src={player.url} controls autoPlay playsInline className="w-full max-h-[80vh] bg-black rounded-lg" />
          </div>
        </div>
      )}
    </div>
  );
}
