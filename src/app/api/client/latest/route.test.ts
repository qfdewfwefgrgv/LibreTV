import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GET as latest } from './route';
import { GET as download } from '../download/[name]/route';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libretv-client-'));
process.env.CLIENT_DIST_DIR = dir;

afterEach(() => {
  for (const name of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, name));
});

describe('client release api', () => {
  it('列出已放到下载目录的安装包', async () => {
    fs.writeFileSync(path.join(dir, 'LibreTV_0.1.3_x64-setup.exe'), 'exe-bytes');
    fs.writeFileSync(path.join(dir, 'LibreTV_0.1.3_arm64.apk'), 'apk-bytes');
    const res = await latest();
    const data = (await res.json()) as {
      version: string;
      packages: { id: string; available: boolean; size: number; url: string; sha256?: string }[];
    };
    expect(res.status).toBe(200);
    expect(data.version).toBe('0.1.3');
    expect(data.packages.find((item) => item.id === 'windows-exe')).toMatchObject({
      available: true,
      size: 9,
      url: '/api/client/download/LibreTV_0.1.3_x64-setup.exe',
    });
    expect(data.packages.find((item) => item.id === 'windows-exe')?.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(data.packages.find((item) => item.id === 'windows-msi')?.available).toBe(false);
    expect(data.packages.find((item) => item.id === 'android-apk')?.available).toBe(true);
  });

  it('只允许下载白名单安装包', async () => {
    fs.writeFileSync(path.join(dir, 'LibreTV_0.1.3_x64-setup.exe'), 'exe-bytes');
    const ok = await download(new Request('http://localhost/api/client/download/LibreTV_0.1.3_x64-setup.exe'), {
      params: Promise.resolve({ name: 'LibreTV_0.1.3_x64-setup.exe' }),
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-disposition')).toContain('LibreTV_0.1.3_x64-setup.exe');
    expect(await ok.text()).toBe('exe-bytes');

    const blocked = await download(new Request('http://localhost/api/client/download/../.env'), {
      params: Promise.resolve({ name: '../.env' }),
    });
    expect(blocked.status).toBe(404);
  });
});
