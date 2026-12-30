import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { findById, toIdentity } from '@/lib/users';
import { issueScanTicket, readScanTicket, scanPollAllowed, takeScanTicket, type ScanProvider } from '@/lib/scan-ticket';
import { createSession, isCrossSiteWrite, publicOrigin, writeSessionCookies } from '@/lib/session-attach';

export const runtime = 'nodejs';

function providerOf(value: unknown): ScanProvider | null {
  return value === 'wechat' || value === 'qq' ? value : null;
}

/** 电脑端申请一张扫码登录凭证，并得到确认页二维码 */
export async function POST(req: Request) {
  if (isCrossSiteWrite(req)) {
    return NextResponse.json({ success: false, error: '拒绝跨站请求' }, { status: 403 });
  }
  let body: { provider?: unknown } = {};
  try {
    body = (await req.json()) as { provider?: unknown };
  } catch {
    return NextResponse.json({ success: false, error: '请求格式错误' }, { status: 400 });
  }
  const provider = providerOf(body.provider);
  if (!provider) return NextResponse.json({ success: false, error: '不支持的扫码方式' }, { status: 400 });
  const issued = issueScanTicket(provider);
  const path = provider === 'qq' ? '/login/qq-scan' : '/login/scan';
  const url = `${publicOrigin(req)}${path}?ticket=${encodeURIComponent(issued.ticket)}`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 220, color: { dark: '#0f172a', light: '#ffffff' } });
  const image = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
  return NextResponse.json({ success: true, ticket: issued.ticket, pollSecret: issued.pollSecret, url, image });
}

/** 电脑端轮询。手机确认后，这一次响应写下登录会话。 */
export async function GET(req: Request) {
  if (isCrossSiteWrite(req)) {
    return NextResponse.json({ success: false, error: '拒绝跨站请求' }, { status: 403 });
  }
  const params = new URL(req.url).searchParams;
  const ticket = params.get('ticket') || '';
  const pollSecret = params.get('poll') || '';
  if (!scanPollAllowed(ticket, pollSecret)) {
    return NextResponse.json({ success: false, error: '扫码凭证无效' }, { status: 403 });
  }
  const pending = readScanTicket(ticket);
  if (!pending) return NextResponse.json({ success: true, status: 'expired' });
  const taken = takeScanTicket(ticket, pollSecret);
  if (!taken) return NextResponse.json({ success: true, status: 'pending' });

  let identity = taken.identity;
  if (identity.role !== 'guest') {
    const stored = findById(identity.sub);
    if (!stored) return NextResponse.json({ success: true, status: 'expired' });
    identity = toIdentity(stored);
  }
  const packed = createSession(identity, req, taken.provider === 'wechat' ? 'scan-wechat' : 'scan-qq');
  const res = NextResponse.json({
    success: true,
    status: 'confirmed',
    user: identity,
    token: packed.session.token,
    expiresAt: packed.session.expiresAt,
  });
  writeSessionCookies(res, packed);
  return res;
}
