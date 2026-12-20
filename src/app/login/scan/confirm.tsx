'use client';

import { useState } from 'react';
import { Header } from '@/components/header';
import { SiteFooter } from '@/components/site-footer';
import { useAuth } from '@/components/auth';
import { api } from '@/lib/client-api';

const ROLE_LABEL: Record<string, string> = {
  guest: '访客',
  user: '普通用户',
  admin: '管理员',
  developer: '开发者',
};

/** 手机扫码后的确认页。当前登录身份会交给出示二维码的那台电脑。 */
export function ScanConfirm({ ticket }: { ticket: string }) {
  const { checked, verified, user, openLogin } = useAuth();
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await api.confirmScan(ticket);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '确认失败');
    } finally {
      setBusy(false);
    }
  };

  const name = user?.username || '访客';
  const role = ROLE_LABEL[user?.role || 'guest'] ?? user?.role;

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 w-full max-w-md mx-auto px-4 py-10">
        <h1 className="text-xl font-bold text-content">确认登录</h1>
        <p className="mt-1 text-sm text-muted">确认后，出示二维码的电脑会登录成这台手机上的当前账号。</p>
        <div className="mt-6 rounded-xl border border-line p-5">
          {!ticket ? (
            <p className="text-sm text-danger">缺少登录凭证，请重新扫码。</p>
          ) : !checked ? (
            <p className="text-sm text-faint">正在检查登录状态…</p>
          ) : done ? (
            <p className="text-sm text-content">电脑已登录，可以关闭这个页面。</p>
          ) : !verified ? (
            <div>
              <p className="text-sm text-muted mb-3">这台手机还没有登录。先登录，再确认把这个账号交给电脑。</p>
              <button className="btn-primary w-full" onClick={openLogin}>
                去登录
              </button>
            </div>
          ) : (
            <div>
              <p className="text-sm text-content">
                将以 <span className="font-medium">{name}</span>
                <span className="text-faint">（{role}）</span> 登录电脑
              </p>
              <button className="btn-primary w-full mt-4" disabled={busy} onClick={confirm}>
                {busy ? '确认中…' : '确认登录'}
              </button>
            </div>
          )}
          {error && <p className="text-sm text-danger mt-3">{error}</p>}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
