'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Drawer } from './drawer';
import { Icon } from './icon';
import { useToast } from './toast';
import { useAuth } from './auth';
import { downloadAccountId, taskIsVisible } from '@/lib/download-storage';
import {
  DOWNLOAD_HEARTBEAT_MS, canRecoverDownload, changeDownloadTask, discardAbandonedDownload,
  downloadLeaseUntil, queueEpisodeDownloads, updateDownloadRun, withDownloadTaskLock,
  type BatchDownloadEpisode,
} from '@/lib/download-queue';
import {
  completeAppDownload,
  db,
  hasRoomForBytes,
  getStorageRoom,
  saveDownloadedFile,
  saveDownloadedChunk,
  deleteDownloadedChunks,
  type DownloadTaskEntry,
  type DownloadEpisode,
  type StorageRoom,
} from '@/lib/db';
import {
  PauseResumeController,
  clearDownloadChunks,
  runDownloadJob,
  supportsChunkCache,
  type DownloadProgress,
  type DownloadOption,
} from '@/lib/m3u8-downloader';
import { loadDownloadSettings, saveDownloadSettings, MIRROR_MAX_BYTES } from '@/lib/download-settings';
import {
  appLibraryTarget,
  detectSaveEnvironment,
  handOffToBrowserDownload,
  pickSaveTarget,
  type LibraryMirror,
  type SaveEnvironment,
  type SaveTarget,
} from '@/lib/download-saver';
import { Switch } from './settings-shared';
import { useHideCornerActions } from './hide-corner';
import { recordMemory } from '@/lib/user-memory';
import { diagnosticReason, recordDiagnostic } from '@/lib/diagnostic-log';

/**
 * 全局下载管理器（UI 采用本站 Drawer 模式）：
 * - 入口：header 下载图标 + 播放页「下载本集」（均派发 window 事件）；
 * - 并发：全局最多同时进行 3 个任务，其余排队（waiting）；
 * - 断点：已下载分片写入 Cache Storage（网络层断点）；
 *   保存目标（FS Access / 内存）活不过页面刷新，恢复时由用户点击「继续」重新选择。
 */

const MAX_CONCURRENT_DOWNLOADS = 3;
/** 进度落库节流间隔：整集动辄上千分片，逐片「写库 + 全量查询 + setState」会把长任务页面拖垮 */
const PROGRESS_PERSIST_INTERVAL_MS = 1000;
const ADD_TASK_EVENT = 'libretv:add-download';
const ADD_BATCH_EVENT = 'libretv:add-download-batch';
const SHOW_MANAGER_EVENT = 'libretv:show-download-manager';
export const DOWNLOADS_UPDATED_EVENT = 'libretv:downloads-updated';

export interface AddDownloadPayload extends DownloadOption {
  url: string;
  title: string;
  format?: 'TS' | 'MP4';
  episode?: DownloadEpisode;
}

interface AddDownloadBatchPayload {
  episodes: BatchDownloadEpisode[];
  ownerId: string;
  destination: 'app' | 'browser';
  preferredHeight: number;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GB`;
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

/** 把底层英文错误翻译成用户能看懂的中文，避免 toast 里出现一串「指令式」报错 */
function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const map: [RegExp, string][] = [
    [/Failed to fetch|NetworkError|network error|ERR_NETWORK/i, '网络连接失败，请检查网络后重试'],
    [/ERR_BLOCKED|CORS|Access-Control/i, '被跨域拦截，请开启「经服务器中转下载」后重试'],
    [/QuotaExceeded|quota/i, '设备存储空间不足，请清理后重试'],
    [/timeout|timed out|ETIMEDOUT/i, '连接超时，请重试'],
    [/ERR_ABORTED|AbortError/i, '下载被中断'],
    [/存储空间不足|StorageSpace/i, '设备存储空间不足，请清理空间后重试'],
    [/文件不完整|分片.*缺失/i, '文件不完整，请删除后重新下载'],
  ];
  for (const [re, zh] of map) if (re.test(msg)) return zh;
  return msg;
}

/** 运行中的任务句柄（不进持久化） */
interface RunningHandle {
  abort: AbortController;
  pause: PauseResumeController;
  runId: string;
  ownerId?: string;
  cancelled?: boolean;
}

export function DownloadManager({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const { verified, user, openLogin } = useAuth();
  const owner = downloadAccountId(verified, user);
  useHideCornerActions(isOpen);
  const [tasks, setTasks] = useState<DownloadTaskEntry[]>([]);
  const [saveEnv, setSaveEnv] = useState<SaveEnvironment>('mobile');
  const [chunkCache, setChunkCache] = useState(true);
  const [proxy, setProxy] = useState(false);
  const [libraryMirror, setLibraryMirror] = useState(true);
  const [saveToDisk, setSaveToDisk] = useState(false);
  const [storageRoom, setStorageRoom] = useState<StorageRoom | null>(null);
  const running = useRef(new Map<string, RunningHandle>());
  const targets = useRef(new Map<string, SaveTarget>());
  const activeAccount = useRef(owner);
  const scheduleRef = useRef<() => void>(() => {});

  const refresh = useCallback(() => {
    const env = detectSaveEnvironment();
    void db.downloads.orderBy('createdAt').reverse().filter((entry) => taskIsVisible(entry, env, owner))
      .toArray().then((entries) => {
        if (owner === activeAccount.current) setTasks(entries);
      }).catch(() => {});
    window.dispatchEvent(new Event(DOWNLOADS_UPDATED_EVENT));
  }, [owner]);

  const buildMirror = useCallback((title: string, episode?: DownloadEpisode): LibraryMirror | undefined => {
    const ownerId = activeAccount.current;
    if (!ownerId || !loadDownloadSettings().libraryMirror) return undefined;
    return {
      title,
      maxBytes: MIRROR_MAX_BYTES,
      persist: async (entry) => {
        if (activeAccount.current !== ownerId) throw new Error('账号已切换');
        await saveDownloadedFile({ ...entry, episode, ownerId });
      },
      chunked: {
        writeChunk: saveDownloadedChunk,
        finishMeta: async (meta) => {
          if (activeAccount.current !== ownerId) throw new Error('账号已切换');
          await saveDownloadedFile({
            ...meta,
            blob: new Blob([]),
            chunked: true,
            ownerId,
            episode,
          });
        },
        cleanup: deleteDownloadedChunks,
        roomCheck: hasRoomForBytes,
      },
      roomCheck: hasRoomForBytes,
      onResult: (ok, message) => { if (!ok && message) toast(message, 'info'); },
    };
  }, [toast]);

  const startTask = useCallback((entry: DownloadTaskEntry) => withDownloadTaskLock(entry.id, async () => {
    const env = detectSaveEnvironment();
    if (!taskIsVisible(entry, env, activeAccount.current) || running.current.has(entry.id) ||
        running.current.size >= MAX_CONCURRENT_DOWNLOADS) return;

    const runId = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    const abort = new AbortController();
    const pause = new PauseResumeController();
    const handle: RunningHandle = { runId, abort, pause, ownerId: entry.ownerId };
    running.current.set(entry.id, handle);
    let target: SaveTarget | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let lastPersistAt = 0;
    let handedOff = false;

    const onProgress = (progress: DownloadProgress) => {
      if (abort.signal.aborted) return;
      setTasks((previous) => previous.map((task) => task.id === entry.id
        ? { ...task, finished: progress.current, total: progress.total } : task));
      const now = Date.now();
      if (progress.status === 'downloading' && now - lastPersistAt < PROGRESS_PERSIST_INTERVAL_MS) return;
      lastPersistAt = now;
      void updateDownloadRun(entry.id, runId, { finished: progress.current, total: progress.total }).catch(() => {});
    };

    const renew = async () => {
      if (await updateDownloadRun(entry.id, runId, { leaseUntil: downloadLeaseUntil() })) return;
      abort.abort();
      pause.resume();
    };

    try {
      const accepted = await changeDownloadTask(entry.id, (current) => (
        current.status === 'waiting' && taskIsVisible(current, env, activeAccount.current)
          ? { status: 'downloading', runId, leaseUntil: downloadLeaseUntil(), errorMsg: undefined, handedOff: undefined }
          : null
      ));
      if (!accepted || abort.signal.aborted) return;
      heartbeat = setInterval(() => { void renew().catch(() => {}); }, DOWNLOAD_HEARTBEAT_MS);
      const filename = `${entry.title}.${entry.format.toLowerCase()}`;
      const isLibraryDirect = entry.destination === 'app';
      if (isLibraryDirect) {
        const ownerId = entry.ownerId;
        if (!ownerId) throw new Error('请先登录个人账号');
        target = appLibraryTarget(filename, entry.title, saveDownloadedFile, {
          fileId: runId,
          writeChunk: saveDownloadedChunk,
          finishMeta: async (meta) => {
            if (ownerId !== activeAccount.current || abort.signal.aborted) {
              throw new DOMException('登录状态已改变', 'AbortError');
            }
            clearInterval(heartbeat);
            await completeAppDownload(entry.id, runId, {
              ...meta, blob: new Blob([]), chunked: true, ownerId, episode: entry.episode,
            }, abort.signal);
          },
          cleanup: deleteDownloadedChunks,
          roomCheck: hasRoomForBytes,
        });
      } else {
        target = targets.current.get(entry.id);
        targets.current.delete(entry.id);
        if (!target && env === 'mobile') {
          target = await pickSaveTarget(filename, entry.estimatedBytes, { mirror: buildMirror(entry.title, entry.episode) });
        }
        if (!target) throw new Error('保存位置已失效，请点击「继续」');
      }
      refresh();
      await runDownloadJob({
        taskId: entry.id, url: entry.url, title: entry.title, format: entry.format,
        variant: entry.variant, preferredHeight: entry.preferredHeight, estimatedBytes: entry.estimatedBytes,
        signal: abort.signal, pause, proxy, onProgress, target,
        handOffDirectFile: !isLibraryDirect && env === 'mobile' ? (url) => {
          if (abort.signal.aborted) return false;
          handOffToBrowserDownload(url, filename);
          handedOff = true;
          return true;
        } : undefined,
      });
      clearInterval(heartbeat);
      if (abort.signal.aborted) return;
      if (!isLibraryDirect) {
        const finished = await updateDownloadRun(entry.id, runId, {
          status: 'completed', handedOff, runId: undefined, leaseUntil: undefined,
        });
        if (!finished) return;
      }
      void clearDownloadChunks(entry.id);
      const where = handedOff ? '已交给浏览器下载' : isLibraryDirect ? '已存入「我的影库」' : '已保存';
      recordMemory({
        id: `download:${entry.title}`,
        kind: 'download',
        title: entry.title,
        detail: `${entry.format.toUpperCase()} · ${where}`,
        href: '/downloads',
      });
      toast(`《${entry.title}》${where}`, 'success');
    } catch (err) {
      if (!abort.signal.aborted) {
        recordDiagnostic('download-error', { feature: 'download', reason: diagnosticReason(err) });
        const reason = friendlyError(err);
        await updateDownloadRun(entry.id, runId, {
          status: 'error', errorMsg: reason, runId: undefined, leaseUntil: undefined,
        }).catch(() => {});
        toast(`《${entry.title}》下载失败：${reason}`, 'error');
      }
    } finally {
      clearInterval(heartbeat);
      await target?.abort().catch(() => {});
      if (handle.cancelled) await clearDownloadChunks(entry.id);
      else if (abort.signal.aborted) await updateDownloadRun(entry.id, runId, {
        status: 'paused', runId: undefined, leaseUntil: undefined,
      }).catch(() => {});
      running.current.delete(entry.id);
      refresh();
      scheduleRef.current();
      void getStorageRoom().then(setStorageRoom);
    }
  }).catch(() => { toast('无法启动下载任务', 'error'); }), [buildMirror, proxy, refresh, toast]);

  const scheduleNext = useCallback(() => {
    const env = detectSaveEnvironment();
    void db.downloads.orderBy('createdAt').filter((entry) =>
      entry.status === 'waiting' && taskIsVisible(entry, env, activeAccount.current)).toArray()
      .then((waiting) => {
        for (const entry of waiting) {
          if (running.current.size >= MAX_CONCURRENT_DOWNLOADS) break;
          void startTask(entry);
        }
      }).catch(() => {});
  }, [startTask]);

  useEffect(() => {
    scheduleRef.current = scheduleNext;
  }, [scheduleNext]);

  useEffect(() => {
    activeAccount.current = owner;
    setTasks([]);
    for (const job of running.current.values()) {
      if (!job.ownerId || job.ownerId === owner) continue;
      job.abort.abort();
      job.pause.resume();
    }
    refresh();
  }, [owner, refresh]);

  useEffect(() => {
    const settings = loadDownloadSettings();
    setProxy(settings.proxy);
    setLibraryMirror(settings.libraryMirror);
    setSaveToDisk(settings.saveToDisk);
  }, []);

  useEffect(() => {
    const onAdd = (event: Event) => {
      const detail = (event as CustomEvent<AddDownloadPayload>).detail;
      if (!detail?.url || !detail?.title) return;
      const env = detectSaveEnvironment();
      const ownerId = activeAccount.current;
      const settings = loadDownloadSettings();
      // 默认把「我的影库」作为所有端的默认保存路径，免去每次弹出系统路径选择器；
      // 仅当用户在下载管理里显式开启「另存为到本地磁盘文件夹」时，才走选路径/系统下载。
      const directToLibrary = env === 'app' || !settings.saveToDisk;
      if (directToLibrary && !ownerId) {
        toast('请登录个人账号后下载到我的影库', 'info');
        openLogin();
        return;
      }
      const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const format = detail.format ?? 'MP4';
      const filename = `${detail.title}.${format.toLowerCase()}`;
      // 仅在显式开启本地磁盘保存时才在点击手势内弹路径选择器。
      const picking = directToLibrary ? Promise.resolve(undefined)
        : pickSaveTarget(filename, detail.estimatedBytes, { mirror: buildMirror(detail.title, detail.episode) });
      void picking.then(async (target) => {
        try {
          if (ownerId !== activeAccount.current) {
            await target?.abort();
            return;
          }
          if (target) targets.current.set(id, target);
          await db.downloads.put({
            id, url: detail.url, title: detail.title, format,
            episode: detail.episode, variant: detail.variant, estimatedBytes: detail.estimatedBytes,
            destination: directToLibrary ? 'app' : 'browser', ownerId: ownerId ?? undefined,
            status: 'waiting', finished: 0, total: 0, errorNum: 0, createdAt: Date.now(), updatedAt: Date.now(),
          });
          refresh();
          window.dispatchEvent(new CustomEvent(SHOW_MANAGER_EVENT));
          scheduleNext();
        } catch (error) {
          targets.current.delete(id);
          await target?.abort().catch(() => {});
          throw error;
        }
      }).catch((error) => toast(friendlyError(error), 'info'));
    };
    window.addEventListener(ADD_TASK_EVENT, onAdd);
    return () => window.removeEventListener(ADD_TASK_EVENT, onAdd);
  }, [buildMirror, openLogin, refresh, scheduleNext, toast]);

  useEffect(() => {
    const onAddBatch = (event: Event) => {
      const detail = (event as CustomEvent<AddDownloadBatchPayload>).detail;
      if (!detail?.episodes?.length || !detail.ownerId || detail.ownerId !== activeAccount.current) return;
      const destination = detectSaveEnvironment() === 'app' ? 'app' : detail.destination;
      const isCurrentAccount = () => detail.ownerId === activeAccount.current;
      void queueEpisodeDownloads(detail.episodes, detail.ownerId, destination, detail.preferredHeight, isCurrentAccount)
        .then(({ queued, skipped, failed }) => {
          if (!isCurrentAccount()) return;
          const summary = [
            queued ? (destination === 'app' ? `已排队 ${queued} 集` : `待选择保存位置 ${queued} 集`) : '没有新增任务',
            skipped ? `跳过 ${skipped} 集（已有文件或任务）` : '',
            failed ? `${failed} 集可在下载管理中重试` : '',
          ].filter(Boolean).join('，');
          toast(summary, queued ? 'success' : 'info');
          refresh();
          requestShowDownloadManager();
          if (queued && destination === 'app') scheduleNext();
        })
        .catch((error) => { if (isCurrentAccount()) toast(friendlyError(error), 'error'); });
    };
    window.addEventListener(ADD_BATCH_EVENT, onAddBatch);
    return () => window.removeEventListener(ADD_BATCH_EVENT, onAddBatch);
  }, [refresh, scheduleNext, toast]);

  useEffect(() => {
    if (!isOpen) return;
    setSaveEnv(detectSaveEnvironment());
    setChunkCache(supportsChunkCache());
    const settings = loadDownloadSettings();
    setProxy(settings.proxy);
    setLibraryMirror(settings.libraryMirror);
    setSaveToDisk(settings.saveToDisk);
    void getStorageRoom().then(setStorageRoom);
    refresh();
    scheduleNext();
  }, [isOpen, refresh, scheduleNext]);

  const onToggleProxy = (next: boolean) => {
    setProxy(saveDownloadSettings({ proxy: next }).proxy);
    toast(next ? '已开启下载中转' : '已关闭下载中转', 'info');
  };

  const onToggleSaveToDisk = (next: boolean) => {
    setSaveToDisk(saveDownloadSettings({ saveToDisk: next }).saveToDisk);
    toast(next ? '下载时将弹出路径选择 / 交给浏览器保存' : '已设为默认直接存入「我的影库」', 'info');
  };

  const onToggleMirror = (next: boolean) => {
    setLibraryMirror(saveDownloadSettings({ libraryMirror: next }).libraryMirror);
    toast(next ? '下载完成后也会保存到片库' : '下载后仅保存在系统下载目录', 'info');
  };

  const onPauseResume = async (entry: DownloadTaskEntry) => {
    const env = detectSaveEnvironment();
    const handle = running.current.get(entry.id);
    if (!taskIsVisible(entry, env, activeAccount.current)) return;
    try {
      if (handle) {
        if (handle.abort.signal.aborted) return;
        const pauseTask = entry.status === 'downloading';
        if (pauseTask) handle.pause.pause();
        await updateDownloadRun(entry.id, handle.runId, { status: pauseTask ? 'paused' : 'downloading' });
        if (!pauseTask) handle.pause.resume();
      } else {
        const filename = `${entry.title}.${entry.format.toLowerCase()}`;
        const target = entry.destination === 'app' ? undefined
          : await pickSaveTarget(filename, entry.estimatedBytes, { mirror: buildMirror(entry.title, entry.episode) });
        let queued = false;
        try {
          queued = Boolean(await withDownloadTaskLock(entry.id, async (exclusive) => {
            let abandoned: string | undefined;
            const changed = await changeDownloadTask(entry.id, (current) => {
              if (!taskIsVisible(current, env, activeAccount.current) ||
                  current.status === 'completed' || !canRecoverDownload(current, exclusive)) return null;
              abandoned = current.runId;
              return { status: 'waiting', runId: undefined, leaseUntil: undefined, finished: 0, total: 0 };
            });
            if (changed) {
              if (target) {
                const oldTarget = targets.current.get(entry.id);
                targets.current.set(entry.id, target);
                await oldTarget?.abort().catch(() => {});
              }
              await discardAbandonedDownload(abandoned);
            }
            return changed;
          }));
        } finally {
          if (!queued) await target?.abort().catch(() => {});
        }
        if (queued) scheduleNext();
        else toast('任务在另一页面运行，或已经完成', 'info');
      }
      refresh();
    } catch (error) {
      toast(friendlyError(error), 'info');
    }
  };

  const onCancel = async (entry: DownloadTaskEntry) => {
    const env = detectSaveEnvironment();
    if (!taskIsVisible(entry, env, activeAccount.current)) return;
    try {
      const handle = running.current.get(entry.id);
      if (handle) {
        handle.cancelled = true;
        handle.abort.abort();
        handle.pause.resume();
        await changeDownloadTask(entry.id, (current) => !current.runId || current.runId === handle.runId ? 'delete' : null);
      } else {
        const removed = await withDownloadTaskLock(entry.id, async (exclusive) => {
          let abandoned: string | undefined;
          const deleted = await changeDownloadTask(entry.id, (current) => {
            if (!taskIsVisible(current, env, activeAccount.current) || !canRecoverDownload(current, exclusive)) return null;
            abandoned = current.runId;
            return 'delete';
          });
          if (deleted) {
            const target = targets.current.get(entry.id);
            targets.current.delete(entry.id);
            await target?.abort().catch(() => {});
            await Promise.all([clearDownloadChunks(entry.id), discardAbandonedDownload(abandoned)]);
          }
          return deleted;
        });
        if (!removed) {
          toast('任务在另一页面运行，或已经移除', 'info');
          return;
        }
      }
      refresh();
      toast('已移除下载任务', 'info');
    } catch (error) {
      toast(friendlyError(error), 'error');
    }
  };

  const statusLabel: Record<DownloadTaskEntry['status'], string> = {
    waiting: '排队中',
    downloading: '下载中',
    paused: '已暂停',
    completed: '已完成',
    error: '失败',
  };
  const visibleTasks = tasks.filter((task) => taskIsVisible(task, saveEnv, owner));

  return (
    <Drawer open={isOpen} onClose={onClose} title="下载管理" width="max-w-lg">
      <div className="space-y-3">
        <div className="card p-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-content">经服务器中转下载</p>
            <p className="text-xs text-faint">
              直连被跨域 / 防盗链 / 混合内容拦下时开启：整集流量（含分片与密钥）经服务器转发，
              带宽由部署者承担。仅对之后开始的任务生效。
            </p>
          </div>
          <Switch checked={proxy} onChange={onToggleProxy} label="经服务器中转下载" />
        </div>
        {saveEnv !== 'app' && (
          <div className="card p-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-content">改为自选磁盘路径 / 系统下载</p>
              <p className="text-xs text-faint">
                关闭时（默认）免选路径直接存入「我的影库」，下载完可在站内直接离线观看；
                需要存到电脑/手机文件夹时可开启此项，或在影库里单独导出。
              </p>
            </div>
            <Switch checked={saveToDisk} onChange={onToggleSaveToDisk} label="改为自选磁盘路径 / 系统下载" />
          </div>
        )}
        {saveEnv !== 'app' && saveToDisk && (
          <div className="card p-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-content">下载后同时存入片库</p>
              <p className="text-xs text-faint">
                开启后，下载完成的影片会在本机再存一份到「片库」，随时可回看；
                超过 {Math.round(MIRROR_MAX_BYTES / 1048576)}MB 的影片或存储不足时自动只交给系统下载。
              </p>
            </div>
            <Switch checked={libraryMirror} onChange={onToggleMirror} label="下载后同时存入片库" />
          </div>
        )}
        <p className="text-xs text-faint">
          默认保存位置：
          {saveEnv === 'app' || !saveToDisk
            ? '我的影库（免选路径，离线观看）'
            : saveEnv === 'desktop'
              ? '电脑磁盘（弹窗自选路径）'
              : '浏览器下载目录'}
          {saveEnv === 'app' ? ' · 保持 App 打开以继续下载' : chunkCache ? ' · 支持分片缓存' : ''} ·
          同时进行 {Math.min(running.current.size, MAX_CONCURRENT_DOWNLOADS)}/{MAX_CONCURRENT_DOWNLOADS} 个任务
          {' · '}
          <Link href="/downloads" onClick={onClose} className="text-accent hover:underline">
            打开我的影库
          </Link>
        </p>
        {storageRoom && (
          <div
            className={`card p-3 text-xs ${
              storageRoom.available < 512 * 1024 * 1024 ? 'text-amber-400' : 'text-faint'
            }`}
          >
            设备可用空间 {formatBytes(storageRoom.available)}（共 {formatBytes(storageRoom.quota)}）
            {storageRoom.available < 512 * 1024 * 1024
              ? ' · 空间不足，大文件可能无法保存，建议先清理'
              : saveEnv === 'app'
                ? ' · 应用内下载会边下边写入片库，不占满运行内存'
                : ''}
          </div>
        )}
        {visibleTasks.length === 0 && (
          <div className="py-10 text-center text-sm text-faint">
            暂无下载任务。可在播放页下载本集，或在剧集列表中批量下载。
          </div>
        )}
        {visibleTasks.map((t) => {
          const needsSaveTarget = t.status === 'paused' && t.destination === 'browser' &&
            t.preferredHeight !== undefined && !running.current.has(t.id);
          const pct = t.total > 0 ? Math.min(100, Math.max(0, Math.round((t.finished / t.total) * 100))) : 0;
          const isByteMode = t.total > 100000;
          // 分片全部下完后进入合并/转封装阶段：finished===total 但任务还没到 completed
          const merging = t.status === 'downloading' && t.total > 0 && t.finished >= t.total;
          const showBar =
            t.status === 'downloading' || t.status === 'paused' || t.status === 'completed' || t.status === 'error';
          const barPct = t.status === 'completed' ? 100 : pct;
          const barText = needsSaveTarget ? '请选择保存位置' :
            t.status === 'error'
              ? t.errorMsg || '下载中断'
              : t.status === 'completed'
                ? t.handedOff
                  ? '已交给浏览器下载 · 进度见系统通知栏或下载列表'
                  : '已完成'
                : merging
                  ? '分片已下完，正在合并生成视频…'
                  : t.total > 0
                    ? isByteMode
                      ? `${(t.finished / 1048576).toFixed(1)} / ${(t.total / 1048576).toFixed(1)} MB`
                      : `${t.finished} / ${t.total} 分片`
                    : t.finished > 0
                      ? `已下 ${(t.finished / 1048576).toFixed(1)} MB`
                      : '准备中…';
          return (
            <div key={t.id} className="card p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm text-content truncate">{t.title}</p>
                  <p className="text-xs text-faint">
                    {t.format.toUpperCase()} ·{' '}
                    {needsSaveTarget ? '待保存' : t.status === 'completed' && t.handedOff ? '已交给浏览器' : statusLabel[t.status]}
                    {t.preferredHeight ? ` · 优先 ${t.preferredHeight}p` : ''}
                    {t.status === 'downloading' && t.total > 0 && !merging ? ` · ${pct}%` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {t.status === 'downloading' && running.current.has(t.id) && (
                    <button
                      type="button"
                      className="px-2 py-1 rounded bg-chip hover:bg-hover text-xs text-content transition-colors"
                      onClick={() => void onPauseResume(t)}
                    >
                      暂停
                    </button>
                  )}
                  {(t.status === 'paused' || t.status === 'waiting' || t.status === 'error' || (t.status === 'downloading' && !running.current.has(t.id))) && (
                    <button
                      type="button"
                      className="px-2 py-1 rounded bg-chip hover:bg-hover text-xs text-content transition-colors"
                      onClick={() => void onPauseResume(t)}
                    >
                      {t.status === 'error' ? '重试' : needsSaveTarget ? '选择保存位置' : '继续'}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="删除下载任务"
                    className="p-1.5 rounded bg-chip hover:bg-hover text-content transition-colors"
                    onClick={() => void onCancel(t)}
                  >
                    <Icon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              {showBar && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] leading-none">
                    <span className="text-muted truncate">{barText}</span>
                    <span
                      className={`shrink-0 font-semibold tabular-nums ${
                        t.status === 'error' ? 'text-red-400' : 'text-accent'
                      }`}
                    >
                      {barPct}%
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={barPct}
                    aria-label={`${t.title} 下载进度`}
                    className="h-2.5 w-full rounded-full bg-chip border border-line overflow-hidden"
                  >
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ease-out ${
                        t.status === 'error'
                          ? 'bg-red-500/80'
                          : 'bg-gradient-to-r from-accent via-accent3 to-accent2'
                      }`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Drawer>
  );
}

/** 播放页等处调用：把一集加入下载队列（必须在用户手势内调用） */
export function enqueueDownload(payload: AddDownloadPayload): void {
  window.dispatchEvent(new CustomEvent(ADD_TASK_EVENT, { detail: payload }));
}

export function enqueueDownloadBatch(payload: AddDownloadBatchPayload): void {
  window.dispatchEvent(new CustomEvent(ADD_BATCH_EVENT, { detail: payload }));
}

/** header 等处调用：打开下载管理器 */
export function requestShowDownloadManager(): void {
  window.dispatchEvent(new CustomEvent(SHOW_MANAGER_EVENT));
}

/** 全局挂载点：根布局渲染一次，监听打开事件 */
export function GlobalDownloadManager() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onShow = () => setOpen(true);
    window.addEventListener(SHOW_MANAGER_EVENT, onShow);
    return () => window.removeEventListener(SHOW_MANAGER_EVENT, onShow);
  }, []);
  return <DownloadManager isOpen={open} onClose={() => setOpen(false)} />;
}

