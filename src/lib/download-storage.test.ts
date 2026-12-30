import { describe, expect, it } from 'vitest';
import { findAdjacentOfflineEpisode, getOfflineLibraryPlayback, groupDownloadedFiles, libraryPlayHref, taskIsVisible } from './download-storage';
import type { DownloadedFileMeta, DownloadTaskEntry } from './db';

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

  it('同一部剧的多集收成一张卡片，按集数排序', () => {
    const groups = groupDownloadedFiles([
      file({ id: 'e2', title: '庆余年 第2集', episode: { id: 'qy', title: '庆余年', index: 1 }, createdAt: 2 }),
      file({ id: 'e1', title: '庆余年 第1集', episode: { id: 'qy', title: '庆余年', index: 0 }, createdAt: 1 }),
      file({ id: 'm1', title: '哪吒', createdAt: 3 }),
    ]);
    expect(groups.map((group) => group.title)).toEqual(['哪吒', '庆余年']);
    expect(groups[1].files[0].id).toBe('e1');
  });

  it('播完一集后选下一集有断点的版本，同一集的多个版本只计一集', () => {
    const episodes = [
      file({ id: 'e1', title: '第1集', episode: { id: 'series', title: '剧集', index: 0 } }),
      file({ id: 'copy', title: '第2集高清', episode: { id: 'series', title: '剧集', index: 1 } }),
      file({ id: 'e2', title: '第2集', episode: { id: 'series', title: '剧集', index: 1 } }),
      file({ id: 'e3', title: '第3集', episode: { id: 'series', title: '剧集', index: 2 } }),
    ];
    const read = (id: string) => ({
      position: id === 'e1' ? 240 : id === 'e2' ? 42 : 0,
      duration: 240,
      percent: id === 'e1' ? 100 : id === 'e2' ? 18 : 0,
    });
    expect(getOfflineLibraryPlayback(episodes, 'e1', read)).toMatchObject({
      file: { id: 'e2' }, episodeCount: 3, completedEpisodes: 1,
    });
    expect(getOfflineLibraryPlayback(episodes, 'e2', read)?.file.id).toBe('e2');
  });

  it('手动切集只选择同一部剧相邻的已下载集数', () => {
    const episode = { id: 'series', title: '剧集', index: 0 };
    const unrelated = file({ id: 'other', title: '其他剧', episode: { ...episode, id: 'other', index: 1 } });
    const later = file({ id: 'later', title: '第3集', episode: { ...episode, index: 2 } });
    const adjacent = file({ id: 'e2', title: '第2集', episode: { ...episode, index: 1 } });
    expect(findAdjacentOfflineEpisode([unrelated, later], episode, 1)).toBeUndefined();
    expect(findAdjacentOfflineEpisode([unrelated, later, adjacent], episode, 1)?.id).toBe('e2');
    expect(findAdjacentOfflineEpisode([adjacent], later.episode!, -1)?.id).toBe('e2');
  });

  it('默认直存「我的影库」的任务在电脑/手机浏览器下对所属账号可见，对他人不可见', () => {
    const task: DownloadTaskEntry = {
      id: 't1',
      url: 'https://example.com/a.m3u8',
      title: '哪吒',
      format: 'MP4',
      destination: 'app',
      ownerId: 'user-1',
      status: 'waiting',
      finished: 0,
      total: 0,
      errorNum: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    expect(taskIsVisible(task, 'desktop', 'user-1')).toBe(true);
    expect(taskIsVisible(task, 'mobile', 'user-1')).toBe(true);
    expect(taskIsVisible(task, 'desktop', 'user-2')).toBe(false);
    expect(taskIsVisible(task, 'desktop', null)).toBe(false);
  });
});
