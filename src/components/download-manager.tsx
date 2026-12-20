'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Drawer } from './drawer';
import { Icon } from './icon';
import { useToast } from './toast';
import {
  db,
  hasRoomForBytes,
  getStorageRoom,
  saveDownloadedFile,
  saveDownloadedChunk,
  deleteDownloadedChunks,
  type DownloadTaskEntry,
  type StorageRoom,
} from '@/lib/db';
import {
  PauseResumeController,
  clearDownloadChunks,
  runDownloadJob,
  supportsChunkCache,
  type DownloadProgress,
} from '@/lib/m3u8-downloader';
import { loadDownloadSettings, saveDownloadSettings, MIRROR_MAX_BYTES } from '@/lib/download-settings';
import {
  appLibraryTarget,
  detectSaveEnvironment,
  handOffToBrowserDownload,
  isAppWebView,
  pickSaveTarget,
  type ChunkedPersist,
  type LibraryMirror,
  type SaveEnvironment,
  type SaveTarget,
} from '@/lib/download-saver';
import { Switch } from './settings-shared';
import { useHideCornerActions } from './hide-corner';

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
const SHOW_MANAGER_EVENT = 'libretv:show-download-manager';
export const DOWNLOADS_UPDATED_EVENT = 'libretv:downloads-updated';

export interface AddDownloadPayload {
  url: string;
  title: string;
  format?: 'TS' | 'MP4';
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
  /** 恢复后需要用户重选保存位置时置 false */
  hasTarget: boolean;
}

export function DownloadManager({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { toast } = useToast();
  useHideCornerActions(isOpen);
  const [tasks, setTasks] = useState<DownloadTaskEntry[]>([]);
  const [saveEnv, setSaveEnv] = useState<SaveEnvironment>('mobile');
  const [chunkCache, setChunkCache] = useState(true);
  const [proxy, setProxy] = useState(false);
  const [libraryMirror, setLibraryMirror] = useState(true);
  const [storageRoom, setStorageRoom] = useState<StorageRoom | null>(null);
  const running = useRef(new Map<string, RunningHandle>());

  // App 端边下边写：每次 write 落一片，close 只写元信息。
  // 用 useCallback 固定引用，避免任务回调闭包里拿到旧函数。
  const chunkedPersist = useCallback<() => ChunkedPersist>(
    () => ({
      writeChunk: saveDownloadedChunk,
      finishMeta: (meta) =>
        saveDownloadedFile({
          ...meta,
          blob: new Blob([]),
          chunked: true,
        }),
      cleanup: deleteDownloadedChunks,
      roomCheck: async (bytes) => hasRoomForBytes(bytes),
    }),
    []
  );

  const refresh = useCallback(() => {
    void db.downloads.orderBy('createdAt').reverse().toArray().then(setTasks);
  }, []);

  const updateEntry = useCallback(async (id: string, patch: Partial<DownloadTaskEntry>) => {
    await db.downloads.update(id, { ...patch, updatedAt: Date.now() });
    refresh();
  }, [refresh]);

  // 片库镜像：浏览器下载完成后把同一份 Blob 再写一份进 IndexedDB（/downloads 片库可见）。
  // 每次调用时现读设置，避免回调闭包里拿到旧 state。
  const buildMirror = useCallback(
    (title: string): LibraryMirror | undefined => {
      if (!loadDownloadSettings().libraryMirror) return undefined;
      return {
        title,
        maxBytes: MIRROR_MAX_BYTES,
        persist: saveDownloadedFile,
        roomCheck: hasRoomForBytes,
        onResult: (ok, msg) => {
          if (ok) toast(`《${title}》已存入片库，可在「片库」里回看`, 'success');
          else if (msg) toast(`《${title}》：${msg}`, 'info');
        },
      };
    },
    [toast]
  );

  // 下载设置在挂载时读取：抽屉关闭时 header / 播放页也会派发入队事件，
  // 若只在打开抽屉时才读，关闭状态下加入的任务会漏掉用户的中转偏好
  useEffect(() => {
    const s = loadDownloadSettings();
    setProxy(s.proxy);
    setLibraryMirror(s.libraryMirror);
  }, []);

  // —— 任务启动：选目标 → runDownloadJob ——
  const startTask = useCallback(
    async (entry: DownloadTaskEntry, hasTarget: boolean) => {
      if (running.current.has(entry.id)) return;
      const abort = new AbortController();
      const pause = new PauseResumeController();
      running.current.set(entry.id, { abort, pause, hasTarget });
      await updateEntry(entry.id, { status: 'downloading', errorMsg: undefined, handedOff: undefined });

      // 进度：UI 走本地 state 实时刷新，落库按固定间隔节流。整集动辄上千分片，
      // 逐片 updateEntry（写库 + 全量查询 + setState）会让页面越下越卡，
      // 极端情况下长任务被浏览器判定为无响应
      let lastPersistAt = 0;
      const onProgress = (p: DownloadProgress) => {
        const status = p.status === 'done' ? 'completed' : p.status === 'error' ? 'error' : 'downloading';
        setTasks((prev) => prev.map((t) => (t.id === entry.id ? { ...t, finished: p.current, total: p.total, status } : t)));
        const now = Date.now();
        // 状态切换（完成/失败/处理中）必须立刻持久化，纯进度才节流
        if (p.status === 'downloading' && now - lastPersistAt < PROGRESS_PERSIST_INTERVAL_MS) return;
        lastPersistAt = now;
        void db.downloads.update(entry.id, { finished: p.current, total: p.total, status, updatedAt: now });
      };

      // 保存目标：已在用户手势内选好则复用；
      // 应用内保存不依赖手势与选择器，句柄丢失时可当场重建；
      // 其余情况（页面刷新后句柄消亡）用显式报错的空目标，
      // 绝不能静默空写——否则任务会显示完成却产出空文件
      const savedTarget = (
        globalThis as unknown as { __dlSaveTarget?: { id: string; target: SaveTarget } }
      ).__dlSaveTarget;
      const target: SaveTarget =
        savedTarget?.id === entry.id
          ? savedTarget.target
          : isAppWebView()
            ? appLibraryTarget(
                `${entry.title}.${entry.format.toLowerCase()}`,
                entry.title,
                saveDownloadedFile,
                chunkedPersist()
              )
            : {
                kind: 'memory',
                write: async () => {
                  throw new Error('保存位置已失效，请点击「继续」重新选择');
                },
                close: async () => {},
                abort: async () => {},
              };
      const targetKind = target.kind;

      // 手机/平板浏览器：直链影片（mp4 等非 HLS）不进页面内存，改成点击一个指向
      // 服务器 attachment 的链接，由浏览器下载管理器接管——有系统进度、可后台续传。
      // 旧做法是把整集 fetch 进内存再拼 Blob：iOS Safari 不认 <a download>，
      // Android Chrome 对几百 MB 的 blob 直接杀标签页，表现为「点了没反应 / 下载失败」。
      // m3u8 必须前端合并分片，仍走原流程。
      let handedOffToBrowser = false;
      const handOffDirectFile =
        detectSaveEnvironment() === 'mobile'
          ? (resolved: string) => {
              handOffToBrowserDownload(resolved, `${entry.title}.${entry.format.toLowerCase()}`);
              handedOffToBrowser = true;
              return true;
            }
          : undefined;

      const job = runDownloadJob({
        taskId: entry.id,
        url: entry.url,
        title: entry.title,
        format: entry.format,
        signal: abort.signal,
        pause,
        // 中转开关在任务启动时取当前值：切换只影响之后开始的任务，
        // 已在跑的任务保持原有链路，不会下到一半换源
        proxy,
        onProgress,
        target,
        handOffDirectFile,
      });

      void job
        .then(async () => {
          // 直链影片被交给浏览器下载器：此刻文件可能还没开始落盘，
          // 不能标「已完成」——那会让用户以为本机已存好。单独标 handedOff 如实显示。
          await updateEntry(entry.id, { status: 'completed', handedOff: handedOffToBrowser, errorMsg: undefined });
          void clearDownloadChunks(entry.id);
          if (handedOffToBrowser) {
            toast(`《${entry.title}》已交给浏览器下载，进度请在下拉通知栏 / 系统下载列表查看`, 'info');
            return;
          }
          const where =
            targetKind === 'app-library'
              ? '，已存入片库'
              : targetKind === 'fs'
                ? '，已保存到所选位置'
                : '，已交给浏览器下载';
          toast(`《${entry.title}》下载完成${where}`, 'success');
        })
        .catch(async (err: Error) => {
          if (abort.signal.aborted) return; // 用户取消：状态已在取消处理里写好
          const reason = friendlyError(err);
          await updateEntry(entry.id, { status: 'error', errorMsg: reason });
          toast(`《${entry.title}》下载失败：${reason}`, 'error');
        })
        .finally(() => {
          // 分片写入的 App 目标：取消/失败时清掉已落盘的半成品分片。
          // 成功关闭后 done=true，abort 是空操作，不会误删已完成的文件。
          if (targetKind === 'app-library') void target.abort().catch(() => {});
          running.current.delete(entry.id);
          scheduleNext();
        });
    },
    // scheduleNext 刻意不进依赖：它与 startTask 相互引用，进依赖会让回调每帧重建
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toast, updateEntry, proxy]
  );

  // —— 全局并发调度 ——
  const scheduleNext = useCallback(() => {
    void (async () => {
      const runningCount = running.current.size;
      if (runningCount >= MAX_CONCURRENT_DOWNLOADS) return;
      const all = await db.downloads.orderBy('createdAt').toArray();
      const waiting = all.filter((t) => t.status === 'waiting' && !running.current.has(t.id));
      for (const t of waiting.slice(0, MAX_CONCURRENT_DOWNLOADS - runningCount)) {
        const entry = t;
        // 队列恢复的任务没有保存目标：以内存目标启动（分片已在本地，写出快）
        void startTask(
          { ...entry, format: entry.format },
          (globalThis as { __dlSaveTarget?: { id: string } }).__dlSaveTarget?.id === entry.id
        );
      }
    })();
  }, [startTask]);

  // —— 事件：新增任务（用户手势内触发，可安全弹文件选择器） ——
  // 监听器必须常驻：播放页「下载本集」在抽屉关闭时也会派发事件，
  // 若仅 isOpen 时注册，事件会凭空丢失——toast 提示了入队，实际什么都没发生
  useEffect(() => {
    const onAdd = (e: Event) => {
      const detail = (e as CustomEvent<AddDownloadPayload>).detail;
      if (!detail?.url || !detail?.title) return;
      // 无 Cache Storage（App WebView / HTTP 页面 / 老浏览器）不再直接拒绝：
      // 下载器会自动退化为「串行边下边写」，只是没有断点续传。
      // 原先这里硬拦截，导致应用里点下载只弹一行报错、下载管理里什么也看不到
      if (!supportsChunkCache()) {
        toast('当前环境不支持断点续传，下载中断后需重新开始', 'info');
      }
      void (async () => {
        const format = detail.format ?? 'MP4';
        const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const entry: DownloadTaskEntry = {
          id,
          url: detail.url,
          title: detail.title,
          format,
          status: 'waiting',
          finished: 0,
          total: 0,
          errorNum: 0,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        // 先落库再选保存目标：任务立刻出现在下载管理里，
        // 即使随后选位置失败，用户也能看到记录和失败原因（而不是只见一行报错）
        await db.downloads.put(entry);
        refresh();
        // 入队后直接打开下载管理抽屉，用户马上看到进度条（百分比 / 分片数 / 合并中）
        window.dispatchEvent(new CustomEvent(SHOW_MANAGER_EVENT));
        // 用户手势内预选保存目标（FS Access 弹窗必须在手势内）；
        // 应用/手机环境不弹任何选择器，直接返回对应目标
        try {
          const target = await pickSaveTarget(`${detail.title}.${format.toLowerCase()}`, undefined, {
            title: detail.title,
            persistAppFile: saveDownloadedFile,
            chunked: chunkedPersist(),
            mirror: buildMirror(detail.title),
          });
          (globalThis as unknown as { __dlSaveTarget?: { id: string; target: SaveTarget } }).__dlSaveTarget = {
            id,
            target,
          };
        } catch (err) {
          if (err instanceof Error && err.message.includes('取消')) {
            await db.downloads.delete(id);
            refresh();
            toast('已取消下载', 'info');
            return;
          }
          await updateEntry(id, { status: 'error', errorMsg: friendlyError(err) });
          toast(`《${detail.title}》下载失败：${friendlyError(err)}`, 'error');
          return;
        }
        scheduleNext();
        toast(`《${detail.title}》已加入下载队列`, 'success');
      })();
    };

    window.addEventListener(ADD_TASK_EVENT, onAdd);
    return () => {
      window.removeEventListener(ADD_TASK_EVENT, onAdd);
    };
  }, [refresh, scheduleNext, toast, buildMirror]);

  // 抽屉打开时：刷新保存环境与任务列表，并启动排队中的任务
  useEffect(() => {
    if (!isOpen) return;
    setSaveEnv(detectSaveEnvironment());
    setChunkCache(supportsChunkCache());
    // 顺带重读下载设置：多标签页下另一处改了开关也能同步过来
    const s = loadDownloadSettings();
    setProxy(s.proxy);
    setLibraryMirror(s.libraryMirror);
    void getStorageRoom().then(setStorageRoom);
    refresh();
    scheduleNext();
  }, [isOpen, refresh, scheduleNext]);

  const onToggleProxy = (next: boolean) => {
    // 以落库结果为准回写 state：存储不可用（隐私模式）时 UI 不能假装已保存
    setProxy(saveDownloadSettings({ proxy: next }).proxy);
    toast(
      next ? '已开启下载中转，新任务经服务器转发' : '已关闭下载中转，新任务直连源站',
      'info'
    );
  };

  const onToggleMirror = (next: boolean) => {
    setLibraryMirror(saveDownloadSettings({ libraryMirror: next }).libraryMirror);
    toast(
      next ? '已开启：下载完成的影片会同时存入片库，可在「片库」回看' : '已关闭：下载完成后只保留在系统下载目录',
      'info'
    );
  };

  const onPauseResume = async (entry: DownloadTaskEntry) => {
    const handle = running.current.get(entry.id);
    if (handle && entry.status === 'downloading') {
      handle.pause.pause();
      await updateEntry(entry.id, { status: 'paused' });
      return;
    }
    if (entry.status === 'paused' || entry.status === 'waiting' || entry.status === 'error') {
      // 恢复：需要用户手势内重选保存目标（浏览器限制；应用内直接重建目标）
      try {
        const target = await pickSaveTarget(`${entry.title}.${entry.format.toLowerCase()}`, undefined, {
          title: entry.title,
          persistAppFile: saveDownloadedFile,
          chunked: chunkedPersist(),
          mirror: buildMirror(entry.title),
        });
        (globalThis as unknown as { __dlSaveTarget?: { id: string; target: SaveTarget } }).__dlSaveTarget = {
          id: entry.id,
          target,
        };
        if (running.current.has(entry.id)) return;
        await updateEntry(entry.id, { status: 'waiting' });
        scheduleNext();
      } catch (err) {
        if (err instanceof Error && err.message.includes('取消')) toast('已取消', 'info');
      }
      return;
    }
    void handle; // downloading 且无 handle：状态漂移，等待调度器自愈
  };

  const onCancel = async (entry: DownloadTaskEntry) => {
    running.current.get(entry.id)?.abort.abort();
    running.current.delete(entry.id);
    await clearDownloadChunks(entry.id);
    await db.downloads.delete(entry.id);
    refresh();
    // 终态（已完成/失败）删的是记录而非终止任务；文件已保存在用户选择的位置，不受影响
    toast(
      entry.status === 'completed' || entry.status === 'error'
        ? `《${entry.title}》已删除下载记录`
        : `《${entry.title}》已取消下载`,
      'info'
    );
  };

  const statusLabel: Record<DownloadTaskEntry['status'], string> = {
    waiting: '排队中',
    downloading: '下载中',
    paused: '已暂停',
    completed: '已完成',
    error: '失败',
  };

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
          保存位置：
          {saveEnv === 'app'
            ? '应用内片库'
            : saveEnv === 'desktop'
              ? '电脑磁盘（可自选路径）'
              : '浏览器下载目录'}
          {chunkCache ? ' · 支持断点续传' : ' · 当前环境无断点缓存（需 HTTPS 访问）'} ·
          同时进行 {Math.min(running.current.size, MAX_CONCURRENT_DOWNLOADS)}/{MAX_CONCURRENT_DOWNLOADS} 个任务
          {' · '}
          <Link href="/downloads" onClick={onClose} className="text-accent hover:underline">
            打开片库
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
        {tasks.length === 0 && (
          <div className="py-10 text-center text-sm text-faint">
            暂无下载任务。在播放页点击「下载本集」开始。
          </div>
        )}
        {tasks.map((t) => {
          const pct = t.total > 0 ? Math.min(100, Math.max(0, Math.round((t.finished / t.total) * 100))) : 0;
          const isByteMode = t.total > 100000;
          // 分片全部下完后进入合并/转封装阶段：finished===total 但任务还没到 completed
          const merging = t.status === 'downloading' && t.total > 0 && t.finished >= t.total;
          const showBar =
            t.status === 'downloading' || t.status === 'paused' || t.status === 'completed' || t.status === 'error';
          const barPct = t.status === 'completed' ? 100 : pct;
          const barText =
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
                    {t.status === 'completed' && t.handedOff ? '已交给浏览器' : statusLabel[t.status]}
                    {t.status === 'downloading' && t.total > 0 && !merging ? ` · ${pct}%` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {t.status === 'downloading' && (
                    <button
                      type="button"
                      className="px-2 py-1 rounded bg-chip hover:bg-hover text-xs text-content transition-colors"
                      onClick={() => void onPauseResume(t)}
                    >
                      暂停
                    </button>
                  )}
                  {(t.status === 'paused' || t.status === 'waiting' || t.status === 'error') && (
                    <button
                      type="button"
                      className="px-2 py-1 rounded bg-chip hover:bg-hover text-xs text-content transition-colors"
                      onClick={() => void onPauseResume(t)}
                    >
                      继续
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

