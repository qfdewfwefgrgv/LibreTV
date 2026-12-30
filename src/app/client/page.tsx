'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Header } from '@/components/header';
import { ClientDownloadBody } from '@/components/client-download';
import { SiteFooter } from '@/components/site-footer';

function ClientPageBody() {
  const search = useSearchParams();
  const updateMode = search.get('update') === '1';
  return (
    <>
      <Header />
      <main className="mx-auto min-h-[70vh] w-full max-w-xl px-4 py-6">
        <h1 className="mb-4 text-lg font-semibold text-content">
          {updateMode ? '更新客户端' : '下载客户端'}
        </h1>
        <ClientDownloadBody updateMode={updateMode} />
      </main>
      <SiteFooter />
    </>
  );
}

export default function ClientDownloadPage() {
  return (
    <Suspense>
      <ClientPageBody />
    </Suspense>
  );
}
