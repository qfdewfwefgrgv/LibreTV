'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth';

export default function LoginPage() {
  const router = useRouter();
  const { openLogin, verified, checked } = useAuth();

  useEffect(() => {
    if (!checked) return;
    if (!verified) openLogin();
    const timer = window.setTimeout(() => {
      router.replace('/');
    }, 320);
    return () => window.clearTimeout(timer);
  }, [checked, verified, openLogin, router]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center">
      <div className="glass rounded-2xl px-6 py-5 text-center">
        <p className="text-sm text-content font-medium">正在打开登录窗口…</p>
        <p className="text-xs text-muted mt-1.5">如果没有自动弹出，请返回首页点击右上角“登录”。</p>
      </div>
    </div>
  );
}