'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { loginByCarrier } from '@/lib/carrier-login-client';

/** 运营商本机授权一键登录 Hook：点击授权并经阿里云核验后直接完成登录，无需二次输入确认 */
export function useCarrierLogin() {
  const [sdkDialogOpen, setSdkDialogOpen] = useState(false);
  const flow = useRef<AbortController | null>(null);
  const cancel = useCallback(() => flow.current?.abort(), []);
  useEffect(() => cancel, [cancel]);

  const start = async () => {
    if (flow.current) return null;
    const controller = new AbortController();
    flow.current = controller;
    const { signal } = controller;
    try {
      return await loginByCarrier(signal, setSdkDialogOpen);
    } catch (error) {
      if (!signal.aborted) throw error;
      return null;
    } finally {
      flow.current = null;
      setSdkDialogOpen(false);
    }
  };

  return { start, cancel, sdkDialogOpen };
}

