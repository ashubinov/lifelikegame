import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** A calm one-line message when a widget has nothing to show. */
export function WidgetEmpty({
  text,
  children,
}: {
  text: string;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="flex h-full min-h-16 flex-col items-center justify-center gap-2 px-2 text-center">
      <p className="text-[13px] text-text-muted">{text}</p>
      {children}
    </div>
  );
}

export function WidgetLoading(): ReactElement {
  return <div className="mt-1 h-16 animate-pulse rounded-md bg-bg-sunken" aria-hidden="true" />;
}

/** A label + control row inside a widget's settings popover. */
export function SettingsRow({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <div className={cn('flex items-center justify-between gap-3 py-1.5', className)}>
      <span className="text-[13px] text-text-muted">{label}</span>
      {children}
    </div>
  );
}
