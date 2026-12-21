import { afterEach, describe, expect, it, vi } from 'vitest';
import { db, listDownloadedFiles, removeDownloadedFile } from './db';
import { downloadAccountId } from './download-storage';
import type { SessionUser } from './types';

const member: SessionUser = { sub: 'account-a', username: '用户 A', role: 'user' };

afterEach(() => vi.restoreAllMocks());

describe('App 下载库的账号归属', () => {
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
