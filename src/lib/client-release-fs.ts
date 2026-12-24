import fs from 'node:fs';
import path from 'node:path';
import { CLIENT_PACKAGES, isAllowedClientFile } from './client-release';

export function clientDistDir(): string {
  return process.env.CLIENT_DIST_DIR || path.join(process.cwd(), 'client-dist');
}

export function clientFilePath(name: string): string | null {
  if (!isAllowedClientFile(name)) return null;
  return path.join(clientDistDir(), name);
}

export function listClientPackages() {
  return CLIENT_PACKAGES.map((item) => {
    const file = clientFilePath(item.filename);
    let size = 0;
    let available = false;
    if (file && fs.existsSync(file)) {
      size = fs.statSync(file).size;
      available = size > 0;
    }
    return {
      ...item,
      available,
      size,
      url: `/api/client/download/${item.filename}`,
    };
  });
}
