import { afterEach, expect, it, vi } from 'vitest';
import { inspectDownload } from './m3u8-downloader';
import { parseM3u8Playlist } from './m3u8-parse';

const master = 'https://video.example/master.m3u8';
const high = 'https://video.example/high/index.m3u8';
const low = 'https://video.example/low/index.m3u8';
const mime = { 'Content-Type': 'application/vnd.apple.mpegurl' };
const manifest = [
  '#EXTM3U',
  '#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=500000,BANDWIDTH=800000,RESOLUTION=640x360',
  'low/index.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=2400000,RESOLUTION=1280x720',
  'high/index.m3u8',
].join('\n');

afterEach(() => vi.unstubAllGlobals());

it('offers the actual HLS quality choices and uses the selected rendition', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === master) return new Response(manifest, { headers: mime });
    if (url === high || url === low) {
      return new Response('#EXTM3U\n#EXTINF:5,\nsegment.ts\n#EXT-X-ENDLIST', { headers: mime });
    }
    throw new Error(`Unexpected request: ${url}`);
  }));

  const options = await inspectDownload(master, false, new AbortController().signal);
  expect(options).toEqual([
    { variant: { height: 720, bandwidth: 2400000 }, estimatedBytes: 1500000 },
    { variant: { height: 360, bandwidth: 800000 }, estimatedBytes: 500000 },
  ]);
  const parsed = await parseM3u8Playlist(master, 0, undefined, { variant: options[1].variant });
  expect(parsed.segments[0].url).toBe('https://video.example/low/segment.ts');
});

it('uses the declared size for a direct video', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('video', {
    headers: { 'Content-Type': 'video/mp4', 'Content-Length': '123456' },
  })));
  expect(await inspectDownload('https://video.example/movie.mp4', false, new AbortController().signal))
    .toEqual([{ estimatedBytes: 123456 }]);
});

it.each([
  [720, 720, 'high'],
  [540, 360, 'low'],
  [240, 360, 'low'],
  [1080, 720, 'high'],
])('uses the closest available download rendition for a %ip preference', async (height, expected, path) => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url === master
    ? manifest
    : '#EXTM3U\n#EXTINF:5,\nsegment.ts\n#EXT-X-ENDLIST', { headers: mime })));

  const parsed = await parseM3u8Playlist(master, 0, height, { preferAtMost: true });
  expect(parsed.selectedVariant?.height).toBe(expected);
  expect(parsed.segments[0].url).toBe(`https://video.example/${path}/segment.ts`);
});
