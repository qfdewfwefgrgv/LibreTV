import { describe, expect, it } from 'vitest';
import { groupDownloadedFiles, libraryPlayHref } from './download-storage';
import type { DownloadedFileMeta } from './db';

function file(partial: Partial<DownloadedFileMeta> & Pick<DownloadedFileMeta, 'id' | 'title'>): DownloadedFileMeta {
  return {
    filename: `${partial.title}.mp4`,
    mime: 'video/mp4',
    bytes: 10,
    createdAt: 1,
    ...partial,
  };
}

describe('user library playback', () => {
  it('首页影库卡片打开当前用户自己的本地文件', () => {
    expect(libraryPlayHref('dl_1')).toBe('/downloads?play=dl_1');
  });

  it('同一部剧的多集收成一张卡片，点开播放第一集', () => {
    const groups = groupDownloadedFiles([
      file({ id: 'e2', title: '庆余年 第2集', episode: { id: 'qy', title: '庆余年', index: 1 }, createdAt: 2 }),
      file({ id: 'e1', title: '庆余年 第1集', episode: { id: 'qy', title: '庆余年', index: 0 }, createdAt: 1 }),
      file({ id: 'm1', title: '哪吒', createdAt: 3 }),
    ]);
    expect(groups.map((group) => group.title)).toEqual(['哪吒', '庆余年']);
    expect(groups[1].files[0].id).toBe('e1');
  });
});
