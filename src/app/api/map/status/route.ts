import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 只返回是否已配置，绝不返回密钥内容 */
export async function GET() {
  return NextResponse.json(
    { configured: Boolean(process.env.TIANDITU_TK?.trim()) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
