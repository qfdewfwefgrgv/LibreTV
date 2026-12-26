import { NextResponse } from 'next/server';
import { CLIENT_LATEST_VERSION } from '@/lib/client-release';
import { listClientPackages } from '@/lib/client-release-fs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    {
      version: CLIENT_LATEST_VERSION,
      packages: listClientPackages(),
    },
    { headers: { 'cache-control': 'no-store' } }
  );
}
