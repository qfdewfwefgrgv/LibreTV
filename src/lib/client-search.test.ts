import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './client-api';

const source = { key: 'source-a', name: '测试源', url: 'https://example.com/api.php' };
const item = { sourceKey: source.key, sourceName: source.name, vodId: '1', name: '测试影片' };
const sourceEvent = { type: 'source', sourceKey: source.key, ok: true, list: [item] };

function streamEvents(...events: unknown[]) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(events.map((event) => JSON.stringify(event)).join('\n'))));
}

afterEach(() => vi.unstubAllGlobals());

describe('streaming search recovery', () => {
  it('keeps results already received when the stream closes before done', async () => {
    streamEvents(sourceEvent);
    const callback = vi.fn();
    await expect(api.search(item.name, [source], true, { onSource: callback })).resolves.toEqual({
      list: [item], failures: [], incomplete: true,
    });
    expect(callback).toHaveBeenCalledOnce();
  });

  it('distinguishes an interrupted empty stream from a completed search with no matches', async () => {
    streamEvents();
    await expect(api.search(item.name, [source], true, { onSource: vi.fn() })).rejects.toThrow('搜索连接中断');
    streamEvents({ type: 'done', list: [], failures: [] });
    await expect(api.search(item.name, [source], true, { onSource: vi.fn() })).resolves.toEqual({
      list: [], failures: [],
    });
  });
});
