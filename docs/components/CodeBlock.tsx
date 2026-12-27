'use client';

import type { HTMLAttributes } from 'react';
import { useRef } from 'react';
import { cn } from '@/lib/utils';
import { CopyButton } from './CopyButton';

export const CodeBlock = ({
  className,
  children,
  'data-language': language,
  'data-copy': forceCopy,
  ...props
}: HTMLAttributes<HTMLPreElement> & { 'data-language'?: string; 'data-copy'?: string }) => {
  const preRef = useRef<HTMLPreElement>(null);
  const showCopy = (language !== undefined && language !== '') || forceCopy !== undefined;

  return (
    <div className="relative my-6">
      {showCopy && (
        <div className="bg-code-bg flex items-center justify-between rounded-t-(--radius) border-b border-white/10 px-4 py-2">
          {language ? <span className="text-code-fg font-mono text-xs">{language}</span> : <span />}
          <CopyButton text={() => preRef.current?.textContent ?? ''} />
        </div>
      )}
      <pre
        className={cn(
          'bg-code-bg text-code-fg overflow-x-auto rounded-(--radius) p-4',
          showCopy && 'rounded-t-none',
          className,
        )}
        data-language={language}
        {...props}
        ref={preRef}>
        {children}
      </pre>
    </div>
  );
};
