'use client';

import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from './retroui/Button';

interface CopyButtonProps {
  label?: string;
  text: string | (() => string);
  className?: string;
}

export function CopyButton({ label = 'Copy', text, className }: CopyButtonProps) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const [fallback, setFallback] = useState('');
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => clearTimeout(timeout.current), []);
  useEffect(() => {
    if (state === 'manual') {
      dialog.current?.showModal();
      input.current?.select();
    }
  }, [state]);

  const copy = async () => {
    const value = typeof text === 'string' ? text : text();
    if (!value) return;
    clearTimeout(timeout.current);
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
      timeout.current = setTimeout(() => setState('idle'), 2200);
    } catch {
      setFallback(value);
      setState('manual');
    }
  };
  return (
    <>
      <Button
        type="button"
        size="sm"
        onClick={copy}
        className={`min-h-11 gap-2 focus-visible:outline-2 focus-visible:outline-offset-4 ${className ?? ''}`}>
        {state === 'copied' ? <Check size={17} aria-hidden /> : <Copy size={17} aria-hidden />}
        <span aria-live="polite">{state === 'copied' ? 'Copied' : label}</span>
      </Button>
      {state === 'manual' && (
        <dialog
          ref={dialog}
          aria-label="Copy manually"
          onClose={() => setState('idle')}
          className="bg-background text-foreground border-border fixed inset-0 m-auto w-[min(92vw,36rem)] border-2 p-5 text-left shadow-md backdrop:bg-black/50">
          <p className="mb-3 font-bold">Clipboard access is unavailable. Copy the selected text.</p>
          <textarea
            aria-label="Text to copy"
            ref={input}
            readOnly
            value={fallback}
            className="border-border bg-card mb-4 max-h-[50vh] min-h-36 w-full border-2 p-3 font-mono text-sm"
          />
          <Button type="button" onClick={() => dialog.current?.close()}>
            Close
          </Button>
        </dialog>
      )}
    </>
  );
}
