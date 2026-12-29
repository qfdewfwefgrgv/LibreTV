'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Header } from '@/components/header';
import { SiteFooter } from '@/components/site-footer';
import { AdminSecurityPanel } from '@/components/admin-security-panel';
import { AdminDiagnosticsPanel } from '@/components/admin-diagnostics-panel';
import { useAuth } from '@/components/auth';
import { api } from '@/lib/client-api';
import type { AdminOverview } from '@/lib/types';

const ROLE_LABEL: Record<string, string> = {
  guest: '访客',
  user: '普通用户',
  admin: '管理员',
  developer: '开发者',
};

const METHOD_LABEL: Record<string, string> = {
  guest: '访客口令',
  admin: '管理员登录',
  password: '密码登录',
  code: '验证码登录',
  setup: '验证码注册',
  register: '注册',
  device: '本机登录',
  wechat: '微信登录',
  qq: 'QQ 登录',
  'scan-wechat': '微信扫码',
  'scan-qq': 'QQ 扫码',
};

function formatTime(ts: number) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(ts);
}

function yesNo(value: boolean) {
  return value ? '已配置' : '未配置';
}

function names(list: string[]) {
  return list.length ? list.join('、') : '无';
}

/** 管理员 / 开发者查看最近访客和平台参数。其他身份只能看到无权限提示。 */
export default function AdminOverviewPage() {
  const { checked, verified, user, openLogin } = useAuth();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const canManage = user?.role === 'admin' || user?.role === 'developer';

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await api.adminOverview();
      setData(r);
    } catch (e) {
      setData(null);
      setError(e instanceof Error ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (checked && verified && canManage) load();
  }, [checked, verified, canManage, load]);

  const platform = data?.platform;
  const accounts = data?.accounts;
  const params = platform
    ? [
        ['版本', platform.version],
        ['Node', platform.node],
        ['进程已运行', `${platform.uptimeSec} 秒`],
        ['启动时间', formatTime(platform.startedAt)],
        ['访问密码', platform.passwordConfigured ? '已设置' : '未设置'],
        ['代理密钥', platform.proxySecret],
        ['访客口令', platform.guestCode],
        ['调试日志', platform.debug ? '开启' : '关闭'],
        ['请求超时', platform.requestTimeout],
        ['失败重试', platform.maxRetries],
        ['Cookie 安全', platform.cookieSecure],
        ['数据目录', platform.dataDir],
        ['封面图', platform.imageMode],
        ['推荐源', platform.recommendSource],
        ['直播允许内网', platform.liveAllowPrivate ? '是' : '否'],
        ['邮件', yesNo(platform.email)],
        ['短信', yesNo(platform.sms)],
        ['微信登录', yesNo(platform.wechat)],
        ['QQ 登录', yesNo(platform.qq)],
        ['采集站', names(platform.sources)],
        ['直播源', names(platform.liveSources)],
        ['订阅', names(platform.subscriptions)],
      ]
    : [];

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 w-full max-w-4xl mx-auto px-4 py-8">
        <div className="mb-5 flex items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-content">平台信息</h1>
            <p className="mt-1 text-sm text-muted">最近访客、部署参数和账号概况。只有管理员和开发者能看到。</p>
          </div>
          {canManage && (
            <Link href="/admin/users" className="text-sm text-accent hover:underline shrink-0">
              用户管理
            </Link>
          )}
        </div>

        {!checked ? (
          <p className="text-sm text-faint py-10 text-center">正在检查登录状态…</p>
        ) : !verified ? (
          <div className="border border-dashed border-line rounded-xl p-10 text-center">
            <p className="text-sm text-muted mb-3">需要管理员登录后才能查看平台信息</p>
            <button className="btn-primary" onClick={openLogin}>
              去登录
            </button>
          </div>
        ) : !canManage ? (
          <div className="border border-dashed border-line rounded-xl p-10 text-center">
            <p className="text-sm text-muted">当前身份不能查看这些信息</p>
          </div>
        ) : error ? (
          <div className="border border-dashed border-line rounded-xl p-10 text-center">
            <p className="text-sm text-danger mb-3">{error}</p>
            <button className="btn-ghost" onClick={load}>
              重试
            </button>
          </div>
        ) : loading || !data ? (
          <p className="text-sm text-faint py-10 text-center">加载中…</p>
        ) : (
          <div className="space-y-6">
            <AdminSecurityPanel />
            <AdminDiagnosticsPanel />
            {data.stats && (
              <section>
                <h2 className="text-sm font-semibold text-content mb-2">访问概览</h2>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ['今日登录', data.stats.today],
                    ['近 7 天登录', data.stats.last7Days],
                    ['近 7 天活跃账号', data.stats.uniqueUsers7Days],
                    ['最近记录', data.visitors.length],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="rounded-xl border border-line bg-surface p-3">
                      <p className="text-xs text-faint">{label}</p>
                      <p className="mt-1 text-xl font-semibold text-content">{value}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-line bg-surface p-3">
                    <p className="text-xs text-faint mb-2">常用登录方式（近 7 天）</p>
                    <div className="flex flex-wrap gap-2">
                      {data.stats.topMethods.length ? (
                        data.stats.topMethods.map((item) => (
                          <span key={item.name} className="tag bg-chip text-muted">
                            {METHOD_LABEL[item.name] || item.name} · {item.count}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-faint">暂无记录</span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border border-line bg-surface p-3">
                    <p className="text-xs text-faint mb-2">常用设备（近 7 天）</p>
                    <div className="flex flex-wrap gap-2">
                      {data.stats.topDevices.length ? (
                        data.stats.topDevices.map((item) => (
                          <span key={item.name} className="tag bg-chip text-muted">
                            {item.name} · {item.count}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-faint">暂无记录</span>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            )}
            <section>
              <h2 className="text-sm font-semibold text-content mb-2">最近访客</h2>
              <div className="card overflow-x-auto">
                <table className="w-full min-w-[48rem] text-sm">
                  <thead>
                    <tr className="bg-chip text-left text-muted">
                      <th className="px-4 py-2.5 font-medium">时间</th>
                      <th className="px-4 py-2.5 font-medium">账号</th>
                      <th className="px-4 py-2.5 font-medium">方式</th>
                      <th className="px-4 py-2.5 font-medium">设备</th>
                      <th className="px-4 py-2.5 font-medium">IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.visitors.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-10 text-center text-faint">
                          还没有访客记录。有人登录后会出现在这里。
                        </td>
                      </tr>
                    ) : (
                      data.visitors.map((v) => (
                        <tr key={v.id} className="border-t border-line">
                          <td className="px-4 py-2.5 text-muted whitespace-nowrap">{formatTime(v.createdAt)}</td>
                          <td className="px-4 py-2.5 text-content">
                            {v.username}
                            <span className="ml-1.5 text-[11px] text-faint">{ROLE_LABEL[v.role] ?? v.role}</span>
                          </td>
                          <td className="px-4 py-2.5 text-muted">{METHOD_LABEL[v.method] ?? v.method}</td>
                          <td className="px-4 py-2.5 text-muted">{v.device || '未知设备'}</td>
                          <td className="px-4 py-2.5 text-muted">{v.ip}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <h2 className="text-sm font-semibold text-content mb-2">平台参数</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {params.map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-line px-3 py-2">
                    <p className="text-[11px] text-faint">{label}</p>
                    <p className="text-sm text-content mt-0.5 break-all">{value}</p>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-faint">密码、代理密钥、邮件和短信凭据只显示是否已配置，不会出现原文。</p>
            </section>

            <section>
              <h2 className="text-sm font-semibold text-content mb-2">账号概况</h2>
              <div className="grid grid-cols-3 gap-3 mb-3">
                {[
                  ['账号', accounts?.total ?? '—'],
                  ['已绑邮箱', accounts?.emails ?? '—'],
                  ['已绑手机', accounts?.phones ?? '—'],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg border border-line px-3 py-2">
                    <p className="text-[11px] text-faint">{label}</p>
                    <p className="text-lg font-semibold text-content">{value}</p>
                  </div>
                ))}
              </div>
              <div className="card overflow-hidden">
                <table className="w-full min-w-[32rem] text-sm">
                  <thead>
                    <tr className="bg-chip text-left text-muted">
                      <th className="px-4 py-2.5 font-medium">最近注册</th>
                      <th className="px-4 py-2.5 font-medium">角色</th>
                      <th className="px-4 py-2.5 font-medium">联系方式</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(accounts?.recent ?? []).map((u) => (
                      <tr key={`${u.username}-${u.createdAt}`} className="border-t border-line">
                        <td className="px-4 py-2.5 text-content">{u.username}</td>
                        <td className="px-4 py-2.5 text-muted">{ROLE_LABEL[u.role] ?? u.role}</td>
                        <td className="px-4 py-2.5 text-muted">{u.email || u.phone || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
