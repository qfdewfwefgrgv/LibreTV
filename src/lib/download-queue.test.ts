import Dexie from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { completeAppDownload, db, type DownloadedFileEntry, type DownloadTaskEntry } from './db';
import { canRecoverDownload, updateDownloadRun, withDownloadTaskLock } from './download-queue';

const active: DownloadTaskEntry = {
  id: 'task', url: 'https://example.com/movie.mp4', title: '示例', format: 'MP4',
  status: 'downloading', destination: 'app', ownerId: 'a', runId: 'run-1', leaseUntil: 2000,
  createdAt: 1, updatedAt: 1, finished: 1, total: 2, errorNum: 0,
};

const file: DownloadedFileEntry & { ownerId: string } = {
  id: 'run-1', ownerId: 'a', title: '示例', filename: 'film.mp4', mime: 'video/mp4', bytes: 2, createdAt: 0,
  blob: new Blob([]), chunked: true, chunkCount: 1,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubTransaction() {
  return vi.spyOn(db, 'transaction').mockImplementation((...args: unknown[]) => {
    const work = args.at(-1) as () => Promise<unknown>;
    return Dexie.Promise.resolve(work());
  });
}

describe('下载任务恢复和发布', () => {
  it('旧浏览器只恢复过期的下载，获得独占锁后可立即恢复', () => {
    expect(canRecoverDownload(active, false, 1999)).toBe(false);
    expect(canRecoverDownload(active, false, 2000)).toBe(true);
    expect(canRecoverDownload(active, true, 1999)).toBe(true);
    expect(canRecoverDownload({ ...active, runId: undefined }, false, 1999)).toBe(true);
  });

  it('另一个页面持锁时，不执行恢复或删除', async () => {
    const request = vi.fn<(name: string, options: object, callback: (lock: null) => unknown) => Promise<unknown>>()
      .mockImplementation(async (...args) => args[2](null));
    vi.stubGlobal('navigator', {
      locks: { request },
    });
    const work = vi.fn();
    await expect(withDownloadTaskLock(active.id, work)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledWith('libretv-download:task', { ifAvailable: true }, expect.any(Function));
    expect(work).not.toHaveBeenCalled();
  });

  it('已被替换的下载不能改任务状态或发布影片', async () => {
    stubTransaction();
    vi.spyOn(db.downloads, 'get').mockResolvedValue({ ...active, runId: 'run-2' });
    const update = vi.spyOn(db.downloads, 'update');
    const put = vi.spyOn(db.downloadedFiles, 'put');
    await expect(updateDownloadRun(active.id, 'run-1', { status: 'completed' })).resolves.toBe(false);
    await expect(completeAppDownload(active.id, 'run-1', file)).rejects.toHaveProperty('name', 'AbortError');
    expect(update).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it('将片库记录和任务完成状态写入同一事务', async () => {
    const transaction = stubTransaction();
    vi.spyOn(db.downloads, 'get').mockResolvedValue(active);
    const update = vi.spyOn(db.downloads, 'update').mockResolvedValue(1);
    const put = vi.spyOn(db.downloadedFiles, 'put').mockResolvedValue(file.id);
    await completeAppDownload(active.id, 'run-1', file);
    expect(transaction).toHaveBeenCalledOnce();
    expect(transaction).toHaveBeenCalledWith('rw', db.downloads, db.downloadedFiles, expect.any(Function));
    expect(put).toHaveBeenCalledWith(file);
    expect(update).toHaveBeenCalledWith(active.id, expect.objectContaining({
      status: 'completed', runId: undefined, leaseUntil: undefined,
    }));
  });

  it('入库时收到取消会拒绝事务', async () => {
    stubTransaction();
    const controller = new AbortController();
    vi.spyOn(db.downloads, 'get').mockResolvedValue(active);
    vi.spyOn(db.downloads, 'update').mockImplementation(() => {
      controller.abort();
      return Dexie.Promise.resolve(1);
    });
    vi.spyOn(db.downloadedFiles, 'put').mockResolvedValue(file.id);
    await expect(completeAppDownload(active.id, 'run-1', file, controller.signal))
      .rejects.toHaveProperty('name', 'AbortError');
  });
});
