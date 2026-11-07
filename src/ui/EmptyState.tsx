import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface EmptyStateProps {
  title: string;
  hint?: string;
  /** Optional call to action (a Button). */
  action?: ReactNode;
  className?: string;
}

/** A thin monochrome line illustration drawn with theme tokens, never colourful clipart. */
function LineIllustration(): ReactElement {
  return (
    <svg
      width="96"
      height="72"
      viewBox="0 0 96 72"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="text-border-strong"
    >
      <path d="M12 60h72" />
      <path d="M22 60V40l16-12 16 12v20" />
      <path d="M54 60V30l16-14 14 12v32" stroke="var(--accent)" />
      <circle cx="30" cy="20" r="4" />
      <path d="M44 14h6" />
    </svg>
  );
}

export function EmptyState({ title, hint, action, className }: EmptyStateProps): ReactElement {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 py-12 text-center',
        className,
      )}
    >
      <LineIllustration />
      <h2 className="text-[16px] text-text">{title}</h2>
      {hint ? <p className="max-w-sm text-[13px] text-text-muted">{hint}</p> : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}
