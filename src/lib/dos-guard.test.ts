import { beforeEach, describe, expect, it } from 'vitest';
import {
  DOS_TIER_RULES,
  _resetDosGuardForTest,
  addWhitelistIp,
  banIp,
  clearAutoBans,
  evaluateDosRequest,
  getDosSnapshot,
  setUnderAttackMode,
  unbanIp,
} from './dos-guard';

describe('dos-guard 防 DoS / CC 引擎', () => {
  beforeEach(() => {
    _resetDosGuardForTest();
  });

  it('正常访问放行，超过分级限流返回 429 并附带 Retry-After', () => {
    const now = 1_700_000_000_000;
    const max = DOS_TIER_RULES.search.max;
    for (let i = 0; i < max; i++) {
      const r = evaluateDosRequest({ ip: '203.0.113.10', tier: 'search', pathname: '/api/search', now });
      expect(r.allowed).toBe(true);
    }
    const blocked = evaluateDosRequest({ ip: '203.0.113.10', tier: 'search', pathname: '/api/search', now });
    expect(blocked.allowed).toBe(false);
    expect(blocked.status).toBe(429);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });

  it('短时间连续撞限 5 次自动触发阶梯封禁，且解封后立即恢复', () => {
    const now = 1_700_000_000_000;
    const ip = '198.51.100.7';
    for (let i = 0; i < DOS_TIER_RULES.auth.max; i++) {
      evaluateDosRequest({ ip, tier: 'auth', pathname: '/api/auth', now });
    }
    // 连续 5 次撞限触发自动封禁
    for (let k = 0; k < 5; k++) {
      evaluateDosRequest({ ip, tier: 'auth', pathname: '/api/auth', now: now + k * 100 });
    }
    const snap = getDosSnapshot(now + 1000);
    expect(snap.activeAutoBans.some((b) => b.ip === ip && b.level === 1)).toBe(true);

    // 换个完全不同的低频接口也会被自动封禁拦住
    const blockedOther = evaluateDosRequest({ ip, tier: 'general', pathname: '/api/status', now: now + 5000 });
    expect(blockedOther.allowed).toBe(false);
    expect(blockedOther.status).toBe(429);

    unbanIp(ip);
    expect(evaluateDosRequest({ ip, tier: 'general', pathname: '/api/status', now: now + 6000 }).allowed).toBe(true);
  });

  it('黑白名单与本机回环策略生效', () => {
    const now = 1_700_000_000_000;
    expect(banIp('127.0.0.1')).toBe(false);
    expect(banIp('192.0.2.99')).toBe(true);
    const banned = evaluateDosRequest({ ip: '192.0.2.99', tier: 'general', pathname: '/', now });
    expect(banned.allowed).toBe(false);
    expect(banned.status).toBe(403);

    // 加入白名单会自动从黑名单移除并放行无限流量
    expect(addWhitelistIp('192.0.2.99')).toBe(true);
    for (let i = 0; i < 60; i++) {
      expect(evaluateDosRequest({ ip: '192.0.2.99', tier: 'auth', pathname: '/api/auth', now }).allowed).toBe(true);
    }
  });

  it('高危防御模式拒绝未登录请求重接口，登录后按收紧阈值放行', () => {
    const now = 1_700_000_000_000;
    setUnderAttackMode(true);
    const anon = evaluateDosRequest({
      ip: '203.0.113.55',
      tier: 'search',
      pathname: '/api/search',
      authenticated: false,
      now,
    });
    expect(anon.allowed).toBe(false);
    expect(anon.status).toBe(429);

    const authed = evaluateDosRequest({
      ip: '203.0.113.55',
      tier: 'search',
      pathname: '/api/search',
      authenticated: true,
      now,
    });
    expect(authed.allowed).toBe(true);
    expect(clearAutoBans()).toBe(0);
  });
});
