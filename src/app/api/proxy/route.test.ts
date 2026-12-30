/**
 * /api/proxy 下载门控单测：
 * - 播放用的普通代理必须继续免登录（访客能看）；
 * - 一旦带 ?dl=1（服务端加 Content-Disposition 交给浏览器原生下载），
 *   就要求登录——未登录 401，绝不把上游流量转出去；
 * - 文件名优先取 &name=，缺失时从目标地址尾段推导。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const state = vi.hoisted(() => ({
  /** guardRequest 的返回值：null=放行，Response=拒绝 */
  guard: null as Response | null,
  guardCalls: 0,
  /** 记录转发给 handleProxyRequest 的参数 */
  passedOpts: 'NOT_CALLED' as unknown,
}));

vi.mock('@/lib/api-guard', () => ({
  guardRequest: vi.fn(() => {
    state.guardCalls += 1;
    return state.guard ? new NextResponse(JSON.stringify({ error: '未登录' }), { status: 401 }) : null;
  }),
  jsonError: (message: string, status: number) => NextResponse.json({ error: message }, { status }),
}));

vi.mock('@/lib/proxy-handlers', () => ({
  handleProxyRequest: vi.fn(async (_req: Request, _url: string, opts?: unknown) => {
    state.passedOpts = opts;
    return new Response('stub', { status: 200 });
  }),
}));

const TARGET = 'https://cdn.example.com/a/b/movie.mp4';

async function hit(query: string) {
  const { GET } = await import('./route');
  return GET(new Request(`https://dianying.online/api/proxy?url=${encodeURIComponent(TARGET)}${query}`));
}

beforeEach(() => {
  state.guard = null;
  state.guardCalls = 0;
  state.passedOpts = 'NOT_CALLED';
  vi.resetModules();
});

describe('GET /api/proxy', () => {
  it('不带 dl：不查登录，原样代理（访客仍可播放）', async () => {
    const res = await hit('');
    expect(res.status).toBe(200);
    expect(state.guardCalls).toBe(0);
    expect(state.passedOpts).toBeUndefined();
  });

  it('带 dl 且未登录：直接 401，不调用代理处理器', async () => {
    state.guard = new Response('no', { status: 401 });
    const res = await hit('&dl=1');
    expect(res.status).toBe(401);
    expect(state.passedOpts).toBe('NOT_CALLED');
  });

  it('带 dl 且已登录：把文件名交给代理处理器做 attachment', async () => {
    const res = await hit('&dl=1&name=' + encodeURIComponent('第 1 集.mp4'));
    expect(res.status).toBe(200);
    expect(state.passedOpts).toEqual({ attachment: '第 1 集.mp4' });
  });

  it('缺 name 时用目标地址的文件名，避免落成无意义的默认名', async () => {
    await hit('&dl=1');
    expect(state.passedOpts).toEqual({ attachment: 'movie.mp4' });
  });

  it('带 dl 且为访客身份：返回 403，禁止访客用服务器出口批量下载', async () => {
    process.env.PASSWORD = 'proxy-test-pw';
    const { SESSION_COOKIE, signSessionFor } = await import('@/lib/auth');
    const { token } = signSessionFor({ sub: 'guest', username: '访客', role: 'guest' });
    const { GET } = await import('./route');
    const res = await GET(
      new Request(`https://dianying.online/api/proxy?url=${encodeURIComponent(TARGET)}&dl=1`, {
        headers: { cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}` },
      })
    );
    expect(res.status).toBe(403);
    expect(state.passedOpts).toBe('NOT_CALLED');
  });

  it('缺 url 参数仍然 400 且不查登录', async () => {
    const { GET } = await import('./route');
    const res = await GET(new Request('https://dianying.online/api/proxy?dl=1'));
    expect(res.status).toBe(400);
    expect(state.guardCalls).toBe(0);
  });
});
