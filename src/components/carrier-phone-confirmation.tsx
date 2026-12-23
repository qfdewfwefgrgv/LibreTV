'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { loginByCarrier, type CarrierPreview } from '@/lib/carrier-login-client';
import type { SessionUser } from '@/lib/types';

interface PhonePrompt extends CarrierPreview {
  verifyMiddle4: (middle4: string) => Promise<SessionUser>;
  finish: (user: SessionUser | null) => void;
}

export function useCarrierLogin() {
  const [prompt, setPrompt] = useState<PhonePrompt | null>(null);
  const flow = useRef<AbortController | null>(null);
  const cancel = useCallback(() => flow.current?.abort(), []);
  useEffect(() => cancel, [cancel]);

  const start = async () => {
    if (flow.current) return null;
    const controller = new AbortController();
    flow.current = controller;
    const { signal } = controller;
    try {
      return await loginByCarrier((preview, verifyMiddle4) => new Promise<SessionUser | null>((resolve) => {
        if (signal.aborted) {
          resolve(null);
          return;
        }
        const cancelPrompt = () => finish(null);
        const finish = (user: SessionUser | null) => {
          signal.removeEventListener('abort', cancelPrompt);
          setPrompt(null);
          resolve(user);
        };
        signal.addEventListener('abort', cancelPrompt, { once: true });
        setPrompt({ ...preview, verifyMiddle4, finish });
      }), signal);
    } catch (error) {
      if (!signal.aborted) throw error;
      return null;
    } finally {
      flow.current = null;
    }
  };

  return { start, cancel, prompt };
}

export function CarrierPhoneConfirmation({
  prompt,
}: {
  prompt: PhonePrompt | null;
}) {
  return prompt ? <ConfirmationDialog prompt={prompt} /> : null;
}

function ConfirmationDialog({ prompt }: { prompt: PhonePrompt }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const detailId = useId();
  const [middle4, setMiddle4] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    inputRef.current?.focus();
  }, []);

  const submit = useCallback(async (digits: string) => {
    if (submitting) return;
    if (!/^\d{4}$/.test(digits)) {
      setError('请输入手机号中间 4 位数字');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const user = await prompt.verifyMiddle4(digits);
      prompt.finish(user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '核验失败，请重试';
      setError(msg);
      setMiddle4('');
      // 重新聚焦输入框，方便用户直接在当前页重输中间 4 位
      requestAnimationFrame(() => inputRef.current?.focus());
    } finally {
      setSubmitting(false);
    }
  }, [prompt, submitting]);

  const handleChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 4);
    setMiddle4(digits);
    if (error) setError('');
    // 输满 4 位数字后直接在当前页完成核验并以访客登录，无需额外点击或跳转
    if (digits.length === 4) {
      void submit(digits);
    }
  };

  const binding = prompt.action === 'bind';
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={detailId}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        if (!submitting) prompt.finish(null);
      }}
      className="m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-2xl border border-line bg-surface-raised p-6 text-content shadow-2xl backdrop:bg-black/60"
    >
      <h2 id={titleId} className="text-lg font-semibold">核验本机手机号</h2>
      <div id={detailId}>
        <p className="mt-2 text-sm text-muted">
          请输入运营商返回号码的<span className="font-medium text-content">中间 4 位数字</span>：
        </p>
        <div className="my-5 flex items-center justify-center gap-2 text-2xl font-semibold tracking-wider tabular-nums">
          <span>{prompt.prefix}</span>
          <input
            ref={inputRef}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={4}
            value={middle4}
            disabled={submitting}
            onChange={(e) => handleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void submit(middle4);
              }
            }}
            aria-label="手机号中间 4 位数字"
            placeholder="····"
            className="input w-24 px-2 py-1.5 text-center text-2xl font-semibold tracking-[0.28em] tabular-nums"
          />
          <span>{prompt.suffix}</span>
        </div>
        <p className="text-sm text-muted">
          {binding
            ? '输入满 4 位并核验一致后，将绑定到当前账号。'
            : '输入满 4 位并核验一致后，将直接在当前页面以访客身份登录，不进行页面跳转。'}
        </p>
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button
          type="button"
          className="btn-ghost"
          disabled={submitting}
          onClick={() => prompt.finish(null)}
        >
          取消
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={submitting || middle4.length !== 4}
          onClick={() => void submit(middle4)}
        >
          {submitting ? '核验中…' : binding ? '确认绑定' : '访客登录'}
        </button>
      </div>
    </dialog>
  );
}
