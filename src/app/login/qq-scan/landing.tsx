'use client';

import { useEffect } from 'react';
import { Header } from '@/components/header';
import { SiteFooter } from '@/components/site-footer';

/** 扫到二维码后立刻跳到 QQ，用手机上已登录的账号确认。 */
export function QqScanLanding({ ticket, done }: { ticket: string; done: boolean }) {
  useEffect(() => {
    if (!ticket || done) return;
    window.location.replace(`/api/auth/oauth/qq?scanTicket=${encodeURIComponent(ticket)}`);
  }, [ticket, done]);

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 w-full max-w-md mx-auto px-4 py-10">
        <h1 className="text-xl font-bold text-content">{done ? '登录成功' : '正在打开 QQ'}</h1>
        <p className="mt-2 text-sm text-muted">
          {done
            ? 'QQ 已确认。出示二维码的设备会自动登录，这个页面可以关闭。'
            : ticket
              ? '正在跳到 QQ，用当前已登录的账号确认。确认后请回到原来的页面。'
              : '缺少登录凭证，请重新扫码。'}
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
