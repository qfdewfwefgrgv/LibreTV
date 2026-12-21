import { afterEach, describe, expect, it, vi } from 'vitest';
import { db, listDownloadedFiles, removeDownloadedFile } from './db';
import { downloadAccountId, groupDownloadedFiles } from './download-storage';
import type { SessionUser } from './types';

const member: SessionUser = { sub: 'account-a', username: '用户 A', role: 'user' };

afterEach(() => vi.restoreAllMocks());

describe('App 下载库的账号归属', () => {
  it('按片源和影片归组、按集数排序，并保留旧文件的单独入口', () => {
    const file = { id: 'legacy', title: '旧影片', filename: 'film.mp4', mime: 'video/mp4', bytes: 1, createdAt: 0 };
    const series = { id: 'source-a:12', title: '剧集' };
    const groups = groupDownloadedFiles([
      { ...file, id: 'b', episode: { ...series, index: 1 } },
      { ...file, id: 'other', episode: { id: 'source-b:12', title: '剧集', index: 0 } },
      { ...file, id: 'a', episode: { ...series, index: 0 } },
      file,
    ]);
    expect(groups.map((group) => group.files.map((item) => item.id))).toEqual([['a', 'b'], ['other'], ['legacy']]);
  });

  it('只给当前已验证的个人账号打开片库', () => {
    expect(downloadAccountId(true, member)).toBe('account-a');
    expect(downloadAccountId(false, member)).toBeNull();
    expect(downloadAccountId(true, null)).toBeNull();
    expect(downloadAccountId(true, { sub: 'guest', username: '访客', role: 'guest' })).toBeNull();
  });

  it('只向 IndexedDB 请求当前账号的影片', async () => {
    const toArray = vi.fn(async () => []);
    const equals = vi.fn(() => ({ toArray }));
    const where = vi.spyOn(db.downloadedFiles, 'where')
      .mockReturnValue({ equals } as unknown as ReturnType<typeof db.downloadedFiles.where>);
    expect(await listDownloadedFiles('')).toEqual([]);
    expect(where).not.toHaveBeenCalled();
    expect(await listDownloadedFiles(member.sub)).toEqual([]);
    expect(where).toHaveBeenCalledWith('ownerId');
    expect(equals).toHaveBeenCalledWith('account-a');
  });

  it('当前账号无法删除其他账号或旧版未归属的下载', async () => {
    const file = { id: 'file', title: '影片', filename: 'film.mp4', mime: 'video/mp4', bytes: 1, createdAt: 0 };
    vi.spyOn(db.downloadedFiles, 'get')
      .mockResolvedValueOnce({ ...file, ownerId: 'account-b' })
      .mockResolvedValueOnce(file);
    const transaction = vi.spyOn(db, 'transaction');
    await removeDownloadedFile(file.id, member.sub);
    await removeDownloadedFile(file.id, member.sub);
    expect(transaction).not.toHaveBeenCalled();
  });
});
