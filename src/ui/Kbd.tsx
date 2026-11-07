import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** A keyboard-shortcut chip. */
export function Kbd({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <kbd
      className={cn(
        'inline-flex min-w-5 items-center justify-center rounded-sm border border-border bg-bg-sunken px-1.5 font-sans text-[11px] leading-5 text-text-muted',
        className,
      )}
    >
      {children}
    </kbd>
  );
}
