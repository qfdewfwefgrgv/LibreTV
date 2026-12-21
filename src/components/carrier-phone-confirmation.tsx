'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { loginByCarrier, type CarrierPreview } from '@/lib/carrier-login-client';

interface PhonePrompt extends CarrierPreview {
  respond: (confirmed: boolean) => void;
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
      return await loginByCarrier((preview) => new Promise<boolean>((resolve) => {
        if (signal.aborted) {
          resolve(false);
          return;
        }
        const cancelPrompt = () => respond(false);
        const respond = (confirmed: boolean) => {
          signal.removeEventListener('abort', cancelPrompt);
          setPrompt(null);
          resolve(confirmed);
        };
        signal.addEventListener('abort', cancelPrompt, { once: true });
        setPrompt({ ...preview, respond });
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
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const detailId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    cancelRef.current?.focus();
  }, []);

  const binding = prompt.action === 'bind';
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={detailId}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        prompt.respond(false);
      }}
      className="m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-2xl border border-line bg-surface-raised p-6 text-content shadow-2xl backdrop:bg-black/60"
    >
      <h2 id={titleId} className="text-lg font-semibold">确认本机手机号</h2>
      <div id={detailId}>
        <p className="mt-2 text-sm text-muted">请核对运营商返回的号码。</p>
        <p className="my-5 text-center text-2xl font-semibold tracking-wider tabular-nums">{prompt.maskedPhone}</p>
        <p className="text-sm text-muted">{binding ? '确认后将此号码绑定到当前账号。' : '确认后使用此号码登录。'}</p>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button ref={cancelRef} type="button" className="btn-ghost" onClick={() => prompt.respond(false)}>取消</button>
        <button type="button" className="btn-primary" onClick={() => prompt.respond(true)}>
          {binding ? '确认绑定' : '确认登录'}
        </button>
      </div>
    </dialog>
  );
}
