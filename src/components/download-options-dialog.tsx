'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { AddDownloadPayload } from './download-manager';
import { getStorageRoom, type StorageRoom } from '@/lib/db';
import { loadDownloadSettings } from '@/lib/download-settings';
import { detectSaveEnvironment } from '@/lib/download-saver';
import { inspectDownload, type DownloadOption } from '@/lib/m3u8-downloader';

function sizeLabel(bytes: number) {
  return bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(2)} GB`
    : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function DownloadOptionsDialog({
  request,
  onClose,
  onStart,
}: {
  request: AddDownloadPayload;
  onClose: () => void;
  onStart: (option: DownloadOption) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [options, setOptions] = useState<DownloadOption[] | null>(null);
  const [selected, setSelected] = useState(0);
  const [room, setRoom] = useState<StorageRoom | null>(null);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    void inspectDownload(request.url, loadDownloadSettings().proxy, controller.signal).then((result) => {
      clearTimeout(timer);
      if (active) setOptions(result);
    });
    void getStorageRoom().then((available) => { if (active) setRoom(available); });
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [request.url]);

  const choice = options?.[selected];
  const shortfall = room && choice?.estimatedBytes && choice.estimatedBytes > room.available;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-2xl border border-line bg-surface-raised p-5 text-content shadow-2xl backdrop:bg-black/60"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id={titleId} className="text-lg font-semibold">下载本集</h2>
      <p className="mt-1 truncate text-sm text-muted">{request.title}</p>
      {options ? (
        <>
          <label className="mt-4 block text-sm">
            清晰度
            <select
              className="mt-2 w-full rounded-lg border border-line bg-surface p-2.5"
              value={selected}
              onChange={(event) => setSelected(Number(event.target.value))}
            >
              {options.map(({ variant }, i) => (
                <option key={i} value={i}>
                  {variant ? `${variant.height}p · ${(variant.bandwidth / 1_000_000).toFixed(2)} Mbps` : '原始画质'}
                </option>
              ))}
            </select>
          </label>
          <p aria-live="polite" className="mt-3 text-sm text-muted">
            {choice?.estimatedBytes ? `预计占用约 ${sizeLabel(choice.estimatedBytes)}` : '暂时无法估算文件大小'}
            {room && ` · 影库可用 ${sizeLabel(room.available)}`}
          </p>
          <p className="mt-1 text-xs text-faint">
            {loadDownloadSettings().saveToDisk
              ? '保存位置：本地磁盘 / 系统下载（可在下载管理改回我的影库）'
              : '默认保存位置：我的影库（免选路径，下载完可直接离线观看）'}
          </p>
          {shortfall ? <p className="mt-2 text-sm text-danger">预计空间不足，可试试较低清晰度。</p> : null}
        </>
      ) : (
        <p role="status" className="mt-4 text-sm text-muted">正在读取清晰度和文件大小…</p>
      )}
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button type="button" className="btn-ghost" onClick={onClose}>取消</button>
        <button type="button" className="btn-primary" disabled={!choice} onClick={() => { if (choice) onStart(choice); }}>
          开始下载
        </button>
      </div>
    </dialog>
  );
}

export function BatchDownloadOptionsDialog({
  count,
  onClose,
  onStart,
}: {
  count: number;
  onClose: () => void;
  onStart: (height: number, destination: 'app' | 'browser') => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [height, setHeight] = useState(0);
  const [appOnly] = useState(() => detectSaveEnvironment() === 'app');
  const [destination, setDestination] = useState<'app' | 'browser'>(() =>
    !appOnly && loadDownloadSettings().saveToDisk ? 'browser' : 'app');

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-2xl border border-line bg-surface-raised p-5 text-content shadow-2xl backdrop:bg-black/60"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id={titleId} className="text-lg font-semibold">批量下载 {count} 集</h2>
      <label className="mt-4 block text-sm">
        优先清晰度
        <select
          className="mt-2 w-full rounded-lg border border-line bg-surface p-2.5"
          value={height}
          onChange={(event) => setHeight(Number(event.target.value))}
        >
          <option value={0}>自动</option>
          {[2160, 1440, 1080, 720, 480, 360].map((value) => <option key={value} value={value}>{value}p</option>)}
        </select>
      </label>
      <p className="mt-2 text-xs text-faint">
        {height
          ? '没有所选清晰度时，优先选最接近的较低档。只有更高档时选最低档，单画质按源文件下载。'
          : '每集按源站提供的最高码率下载，单画质按源文件下载。'}
      </p>
      {appOnly ? (
        <p className="mt-4 text-sm text-muted">保存到我的影库</p>
      ) : (
        <label className="mt-4 block text-sm">
          保存位置
          <select
            className="mt-2 w-full rounded-lg border border-line bg-surface p-2.5"
            value={destination}
            onChange={(event) => setDestination(event.target.value === 'browser' ? 'browser' : 'app')}
          >
            <option value="app">我的影库</option>
            <option value="browser">本地磁盘 / 系统下载</option>
          </select>
        </label>
      )}
      {destination === 'browser' && (
        <p className="mt-2 text-xs text-faint">加入列表后，到下载管理逐集确认保存位置。</p>
      )}
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button type="button" className="btn-ghost" onClick={onClose}>取消</button>
        <button type="button" className="btn-primary" onClick={() => onStart(height, destination)}>加入下载列表</button>
      </div>
    </dialog>
  );
}
