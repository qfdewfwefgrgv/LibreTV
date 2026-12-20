import crypto from 'node:crypto';

/**
 * 新用户验证码通过后的设密凭证。
 * 验证码已经核销，这张短期凭证用来证明「这个邮箱/手机号刚验证过」，
 * 避免别人跳过验证码直接给任意号码设密码。用过即失效。
 */

export type SignupChannel = 'email' | 'sms';

const TTL_MS = 10 * 60 * 1000;

interface Ticket {
  channel: SignupChannel;
  target: string;
  expiresAt: number;
}

const tickets = new Map<string, Ticket>();

export function issueSignupTicket(channel: SignupChannel, target: string): string {
  const token = crypto.randomBytes(24).toString('base64url');
  tickets.set(token, { channel, target, expiresAt: Date.now() + TTL_MS });
  return token;
}

function readTicket(token: string | undefined): { key: string; channel: SignupChannel; target: string } | null {
  const key = String(token || '').trim();
  if (!key) return null;
  const entry = tickets.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    tickets.delete(key);
    return null;
  }
  return { key, channel: entry.channel, target: entry.target };
}

/** 查看凭证但不作废，密码不一致时用户还可以改完再提交 */
export function peekSignupTicket(token: string | undefined): { channel: SignupChannel; target: string } | null {
  const entry = readTicket(token);
  return entry ? { channel: entry.channel, target: entry.target } : null;
}

export function consumeSignupTicket(token: string | undefined): { channel: SignupChannel; target: string } | null {
  const entry = readTicket(token);
  if (!entry) return null;
  tickets.delete(entry.key);
  return { channel: entry.channel, target: entry.target };
}
