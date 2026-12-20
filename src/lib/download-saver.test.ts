import { describe, expect, it, vi } from 'vitest';
import { appLibraryTarget, StorageSpaceError, type ChunkedPersist } from './download-saver';

const CHUNK_SIZE = 8 * 1024 * 1024;

describe('appLibraryTarget', () => {
  it('stores large downloads as bounded chunks and writes metadata only after completion', async () => {
    const written: { fileId: string; index: number; blob: Blob }[] = [];
    const metadata: Parameters<ChunkedPersist['finishMeta']>[0][] = [];
    const persist: ChunkedPersist = {
      writeChunk: async (fileId, index, blob) => {
        written.push({ fileId, index, blob });
      },
      finishMeta: async (entry) => {
        metadata.push(entry);
      },
      cleanup: async () => {},
      roomCheck: async () => true,
    };
    const target = appLibraryTarget('episode.mp4', 'Episode 1', persist);
    const data = new Uint8Array(CHUNK_SIZE + 13);

    await target.write(data);
    await target.close();

    expect(written.map((chunk) => chunk.blob.size)).toEqual([CHUNK_SIZE, 13]);
    expect(written.map((chunk) => chunk.index)).toEqual([0, 1]);
    expect(metadata).toHaveLength(1);
    expect(metadata[0]).toMatchObject({
      title: 'Episode 1',
      filename: 'episode.mp4',
      bytes: data.byteLength,
      chunkCount: 2,
    });
  });

  it('cleans up partial chunks when storage quota is exhausted', async () => {
    const cleanup = vi.fn(async () => {});
    const persist: ChunkedPersist = {
      writeChunk: async () => {},
      finishMeta: async () => {},
      cleanup,
      roomCheck: async () => false,
    };
    const target = appLibraryTarget('episode.mp4', 'Episode 1', persist);

    await expect(target.write(new Uint8Array(CHUNK_SIZE))).rejects.toBeInstanceOf(StorageSpaceError);
    await target.abort();

    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('uses the source container MIME type for direct-video files', async () => {
    let mime = '';
    const persist: ChunkedPersist = {
      writeChunk: async () => {},
      finishMeta: async (entry) => {
        mime = entry.mime;
      },
      cleanup: async () => {},
      roomCheck: async () => true,
    };
    const target = appLibraryTarget('episode.mkv', 'Episode 1', persist);
    await target.write(new Uint8Array([1, 2, 3]));
    await target.close();
    expect(mime).toBe('video/x-matroska');
  });
});
