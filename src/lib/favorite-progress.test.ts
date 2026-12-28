import Dexie from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyFavoriteCheck, db, dismissFavoriteUpdate, type FavoriteEntry } from './db';
import { api } from './client-api';
import { checkFavoriteUpdates } from './favorite-updates';

const base: FavoriteEntry = {
  id: 'fixture_1', sourceKey: 'fixture', vodId: '1', title: '示例剧集',
  episodeIndex: 0, totalEpisodes: 4, latestEpisodes: 4, addedAt: 10,
};

function stubFavorite(row: FavoriteEntry) {
  vi.spyOn(db, 'transaction').mockImplementation((...args: unknown[]) => {
    const work = args.at(-1) as () => Promise<unknown>;
    return Dexie.Promise.resolve(work());
  });
  vi.spyOn(db.favorites, 'get').mockResolvedValue(row);
  return vi.spyOn(db.favorites, 'update').mockResolvedValue(1);
}

afterEach(() => vi.restoreAllMocks());

describe('favorite episode and release tracking', () => {
  it('saves the actual episode when opening an earlier episode of a favorite', async () => {
    const update = stubFavorite(base);
    await applyFavoriteCheck('fixture', '1', 4, undefined, 2);
    expect(update).toHaveBeenCalledWith(base.id, expect.objectContaining({ episodeIndex: 2 }));
  });

  it('keeps the update flag when the source temporarily returns fewer episodes', async () => {
    const update = stubFavorite({ ...base, hasUpdate: true, latestEpisodes: 6, totalEpisodes: 6, latestRemarks: '更新至6集' });
    const info = await applyFavoriteCheck('fixture', '1', 4, '全4集', 3);
    expect(update).toHaveBeenCalledWith(base.id, expect.objectContaining({
      hasUpdate: true, latestEpisodes: 6, latestRemarks: '更新至6集',
    }));
    expect(info?.latestEpisodes).toBe(6);
  });

  it('keeps the first new episode across checks and updates it when that episode opens', async () => {
    const update = stubFavorite(base);
    await applyFavoriteCheck('fixture', '1', 7);
    expect(update).toHaveBeenLastCalledWith(base.id, expect.objectContaining({
      firstNewEpisodeIndex: 4, hasUpdate: true, episodeIndex: 0,
    }));

    vi.mocked(db.favorites.get).mockResolvedValue({
      ...base, totalEpisodes: 7, latestEpisodes: 7, firstNewEpisodeIndex: 4, hasUpdate: true,
    });
    await applyFavoriteCheck('fixture', '1', 8, undefined, 4);
    expect(update).toHaveBeenLastCalledWith(base.id, expect.objectContaining({
      firstNewEpisodeIndex: 5, hasUpdate: true, episodeIndex: 4,
    }));
    await applyFavoriteCheck('fixture', '1', 7, undefined, 6);
    expect(update).toHaveBeenLastCalledWith(base.id, expect.objectContaining({
      firstNewEpisodeIndex: undefined, hasUpdate: false, episodeIndex: 6,
    }));
  });

  it('clears the update marker without changing episode progress or accepting obsolete checks', async () => {
    const update = stubFavorite({ ...base, hasUpdate: true, firstNewEpisodeIndex: 3 });
    await dismissFavoriteUpdate('fixture', '1');
    const patch = update.mock.calls[0]?.[1];
    expect(patch).toMatchObject({ hasUpdate: false, firstNewEpisodeIndex: undefined });
    expect(patch).not.toHaveProperty('episodeIndex');
    update.mockClear();
    await expect(applyFavoriteCheck('fixture', '1', 8, undefined, undefined, 9)).resolves.toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it('reports a temporarily empty source as a failed check', async () => {
    vi.spyOn(db.favorites, 'toArray').mockResolvedValue([{ ...base, sourceUrl: 'https://example.com/cms' }]);
    vi.spyOn(api, 'detail').mockResolvedValue({
      episodes: [], videoInfo: { title: '示例剧集', sourceKey: 'fixture', sourceName: '示例源' },
    });
    const update = stubFavorite(base);
    await expect(checkFavoriteUpdates({ force: true })).resolves.toMatchObject({ checked: 0, failed: 1, updated: [] });
    expect(update).toHaveBeenCalledWith(base.id, { lastCheckedAt: expect.any(Number) });
  });

  it('records the initial episode count as a baseline without reporting an update', async () => {
    const update = stubFavorite({ ...base, totalEpisodes: 0, latestEpisodes: undefined });
    await expect(applyFavoriteCheck('fixture', '1', 4)).resolves.toMatchObject({ grew: false, hasUpdate: false });
    expect(update).toHaveBeenCalledWith(base.id, expect.objectContaining({ latestEpisodes: 4, hasUpdate: false }));
  });
});
