'use client';

import { useCallback, useEffect, useState } from 'react';
import { cn, formatRelativeTime } from '@/lib/utils';

interface SecuritySnapshot {
  startedAt: number;
  totalChecked: number;
  totalBlocked: number;
  underAttackMode: boolean;
  blacklist: string[];
  whitelist: string[];
  activeAutoBans: { ip: string; until: number; level: number; reason: string; bannedAt: number }[];
  topIps: { ip: string; requestsLastMin: number; banned: boolean; whitelisted: boolean }[];
  recentEvents: { at: number; ip: string; tier: string; path: string; action: string; detail: string }[];
}

const ACTION_LABEL: Record<string, string> = {
  rate_limited: '限流 429',
  auto_banned: '自动封禁',
  blacklisted: '黑名单拦截',
  under_attack_auth: '防御模式拦截',
};

/**
 * 管理员防 DoS / CC 安全防护中心面板：
 * 展示实时拦截数、自动封禁列表、高频访问 IP，并支持一键开启高危防御模式与手动黑白名单管理。
 */
export function AdminSecurityPanel() {
  const [data, setData] = useState<SecuritySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [ipInput, setIpInput] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/security', { cache: 'no-store' });
      const j = (await r.json()) as { success?: boolean } & SecuritySnapshot;
      if (r.ok && j.success) setData(j);
    } catch {
      /* 忽略瞬时网络错误 */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (payload: Record<string, unknown>, okText: string) => {
    setBusy(true);
    setMsg('');
    try {
      const r = await fetch('/api/admin/security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = (await r.json()) as { success?: boolean; error?: string } & SecuritySnapshot;
      if (!r.ok || !j.success) {
        setMsg(j.error || '操作失败');
        return;
      }
      setData(j);
      setMsg(okText);
    } catch {
      setMsg('请求失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <section className="rounded-xl border border-line bg-surface p-4">
        <p className="text-xs text-faint">正在加载防 DoS / CC 防护态势…</p>
      </section>
    );
  }
  if (!data) return null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-content flex items-center gap-1.5">
            <span aria-hidden>🛡</span>
            防 DoS / CC 安全防护中心
          </h2>
          <p className="text-xs text-faint mt-0.5">
            Nginx 边缘限流 + Edge 扫描盾 + 应用分级限流与自动封禁（三层联动防护）
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void act(
                { action: 'toggle_under_attack', enabled: !data.underAttackMode },
                data.underAttackMode ? '已关闭高危防御模式' : '已开启高危防御模式（限流收紧 + 重接口需登录）'
              )
            }
            className={cn(
              'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
              data.underAttackMode
                ? 'border-danger bg-danger/15 text-danger hover:bg-danger/25'
                : 'border-line bg-card text-content hover:border-accent/50 hover:text-accent'
            )}
          >
            {data.underAttackMode ? '🚨 高危防御模式：已开启（点此关闭）' : '🛡 开启高危防御模式'}
          </button>
          <button type="button" className="btn-ghost btn-sm" onClick={() => void load()} disabled={busy}>
            刷新
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-xs text-accent">
          {msg}
        </div>
      )}

      {/* 核心安全指标 */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          ['防护检查总次数', data.totalChecked],
          ['累计拦截攻击', data.totalBlocked],
          ['当前自动封禁 IP', data.activeAutoBans.length],
          ['手动黑 / 白名单', `${data.blacklist.length} / ${data.whitelist.length}`],
        ].map(([label, val]) => (
          <div key={String(label)} className="rounded-xl border border-line bg-surface p-3">
            <p className="text-xs text-faint">{label}</p>
            <p className="mt-1 text-xl font-semibold text-content tabular-nums">{val}</p>
          </div>
        ))}
      </div>

      {/* 手动 IP 黑白名单 */}
      <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={ipInput}
            onChange={(e) => setIpInput(e.target.value)}
            placeholder="输入 IPv4 / IPv6 地址，如 1.2.3.4"
            className="flex-1 min-w-[200px] rounded-lg border border-line bg-card px-3 py-1.5 text-xs text-content"
          />
          <button
            type="button"
            disabled={busy || !ipInput.trim()}
            onClick={() => {
              const target = ipInput.trim();
              setIpInput('');
              void act({ action: 'ban_ip', ip: target }, `已永久封禁 ${target}`);
            }}
            className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-1.5 text-xs text-danger hover:bg-danger/20 disabled:opacity-50"
          >
            加入黑名单
          </button>
          <button
            type="button"
            disabled={busy || !ipInput.trim()}
            onClick={() => {
              const target = ipInput.trim();
              setIpInput('');
              void act({ action: 'whitelist_add', ip: target }, `已将 ${target} 加入白名单`);
            }}
            className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-500 hover:bg-emerald-500/20 disabled:opacity-50"
          >
            加入白名单
          </button>
          {data.activeAutoBans.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void act({ action: 'clear_auto_bans' }, '已清空全部临时自动封禁')}
              className="btn-ghost btn-sm"
            >
              清空自动封禁
            </button>
          )}
        </div>

        {(data.blacklist.length > 0 || data.whitelist.length > 0) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <p className="text-[11px] font-medium text-danger mb-1.5">永久黑名单（{data.blacklist.length}）</p>
              <div className="flex flex-wrap gap-1.5">
                {data.blacklist.length === 0 ? (
                  <span className="text-[11px] text-faint">暂无</span>
                ) : (
                  data.blacklist.map((ip) => (
                    <span key={ip} className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2.5 py-0.5 text-[11px] text-danger">
                      {ip}
                      <button type="button" onClick={() => void act({ action: 'unban_ip', ip }, `已解除封禁 ${ip}`)}>×</button>
                    </span>
                  ))
                )}
              </div>
            </div>
            <div>
              <p className="text-[11px] font-medium text-emerald-500 mb-1.5">放行白名单（{data.whitelist.length}）</p>
              <div className="flex flex-wrap gap-1.5">
                {data.whitelist.length === 0 ? (
                  <span className="text-[11px] text-faint">暂无（本机回环默认放行）</span>
                ) : (
                  data.whitelist.map((ip) => (
                    <span key={ip} className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-500">
                      {ip}
                      <button type="button" onClick={() => void act({ action: 'whitelist_remove', ip }, `已移出白名单 ${ip}`)}>×</button>
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 活跃 IP 与自动封禁 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="rounded-xl border border-line bg-surface p-3.5">
          <h3 className="text-xs font-semibold text-content mb-2">近 1 分钟活跃 IP Top 15</h3>
          {data.topIps.length === 0 ? (
            <p className="text-xs text-faint py-4 text-center">暂无高频外部 IP 记录</p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {data.topIps.map((row) => (
                <div key={row.ip} className="flex items-center justify-between gap-2 text-xs rounded-lg bg-card px-2.5 py-1.5">
                  <span className="font-mono text-content truncate">{row.ip}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="tabular-nums text-muted">{row.requestsLastMin} 次/分</span>
                    {row.banned ? (
                      <button
                        type="button"
                        className="text-[11px] text-accent hover:underline"
                        onClick={() => void act({ action: 'unban_ip', ip: row.ip }, `已解封 ${row.ip}`)}
                      >
                        解封
                      </button>
                    ) : !row.whitelisted ? (
                      <button
                        type="button"
                        className="text-[11px] text-danger hover:underline"
                        onClick={() => void act({ action: 'ban_ip', ip: row.ip }, `已封禁 ${row.ip}`)}
                      >
                        封禁
                      </button>
                    ) : (
                      <span className="text-[11px] text-emerald-500">白名单</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-line bg-surface p-3.5">
          <h3 className="text-xs font-semibold text-content mb-2">最近安全拦截事件</h3>
          {data.recentEvents.length === 0 ? (
            <p className="text-xs text-faint py-4 text-center">运行平稳，暂无攻击拦截记录</p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {data.recentEvents.slice(0, 15).map((ev, i) => (
                <div key={`${ev.at}-${ev.ip}-${i}`} className="rounded-lg bg-card px-2.5 py-1.5 text-[11px] space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-content">{ev.ip}</span>
                    <span className="text-danger font-medium">{ACTION_LABEL[ev.action] || ev.action}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-faint">
                    <span className="truncate">{ev.path} · {ev.detail}</span>
                    <span className="shrink-0">{formatRelativeTime(ev.at)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
