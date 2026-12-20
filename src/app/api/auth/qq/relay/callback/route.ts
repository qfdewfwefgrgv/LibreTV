import { NextResponse } from 'next/server';
import { createSession, publicOrigin, writeSessionCookies } from '@/lib/session-attach';
import { loginWithOAuth, toIdentity } from '@/lib/users';

export const runtime = 'nodejs';

function fail(message: string) {
  const html = `<!doctype html><meta charset="utf-8"><title>QQ 登录失败</title><p>${message.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] || c)}</p><p><a href="/">返回首页</a></p>`;
  return new NextResponse(html, { status: 400, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

/** 心月互联(第三方 QQ 中转)回调：code -> 用户信息 -> 建/找回账号 -> 写登录态 -> 回首页 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = (url.searchParams.get('code') || '').trim();
  const msg = (url.searchParams.get('msg') || '').trim();
  if (!code) return fail('没有收到授权码，请从登录按钮重新进入');

  let raw = '';
  let info: Record<string, any> = {};
  try {
    const r = await fetch(`https://qq.wch666.com/api/get_user_info.php?code=${encodeURIComponent(code)}`, {
      cache: 'no-store',
    });
    raw = await r.text();
    let text = raw.trim();
    // 兼容 JSONP / 包裹文本：截取第一个 { 到最后一个 }
    const a = text.indexOf('{');
    const b = text.lastIndexOf('}');
    if (a >= 0 && b > a) text = text.slice(a, b + 1);
    info = JSON.parse(text);
  } catch (err) {
    console.error('[qq-relay] get_user_info failed, raw=', raw.slice(0, 500), 'err=', err);
    return fail(`获取用户信息失败：${err instanceof Error ? err.message : '未知错误'}`);
  }

  // 调试：打印第三方返回结构，便于核对字段
  console.log('[qq-relay] user info keys=', Object.keys(info).join(','), 'raw=', raw.slice(0, 300));

  const openid = String(info.openid || info.openId || info.open_id || info.openID || '').trim();
  if (!openid) return fail(`第三方没有返回 openid（返回字段：${Object.keys(info).join(',') || '空'}）`);

  const nickname = String(info.nickname || info.nick || info.name || info.nickName || 'QQ用户').trim();
  const user = loginWithOAuth('qq', `relay_${openid}`, nickname);
  const identity = toIdentity(user);
  const packed = createSession(identity, req, 'qq-relay');
  const res = NextResponse.redirect(new URL('/', publicOrigin(req)));
  writeSessionCookies(res, packed);
  return res;
}
