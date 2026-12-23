'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth';

export default function LoginPage() {
  const router = useRouter();
  const { openLogin, verified, checked } = useAuth();

  useEffect(() => {
    if (!checked) return;
    if (verified) {
      router.replace('/');
      return;
    }
    openLogin();
  }, [checked, verified, openLogin, router]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="glass rounded-2xl px-6 py-5 text-center max-w-sm w-full">
        <p className="text-sm text-content font-medium">请完成登录</p>
        <p className="text-xs text-muted mt-1.5">如关闭了登录弹窗，可点击下方按钮重新打开或返回首页。</p>
        <div className="mt-4 flex items-center justify-center gap-2">
          <button type="button" onClick={openLogin} className="btn-primary btn-sm">
            打开登录窗口
          </button>
          <Link href="/" className="btn-ghost btn-sm">
            返回首页
          </Link>
        </div>
      </div>
    </div>
  );
}