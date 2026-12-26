import fs from 'node:fs';
import { Readable } from 'node:stream';
import { NextResponse } from 'next/server';
import { clientFilePath } from '@/lib/client-release-fs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TYPES: Record<string, string> = {
  '.exe': 'application/vnd.microsoft.portable-executable',
  '.msi': 'application/x-msi',
  '.apk': 'application/vnd.android.package-archive',
};

export async function GET(_req: Request, context: { params: Promise<{ name: string }> }) {
  const name = decodeURIComponent((await context.params).name || '');
  const file = clientFilePath(name);
  if (!file || !fs.existsSync(file)) {
    return NextResponse.json({ success: false, error: '安装包不存在' }, { status: 404 });
  }
  const stat = fs.statSync(file);
  const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
  const body = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
  return new NextResponse(body, {
    status: 200,
    headers: {
      'content-type': TYPES[ext] || 'application/octet-stream',
      'content-length': String(stat.size),
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'no-store',
    },
  });
}
