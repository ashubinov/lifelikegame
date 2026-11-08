import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes, ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/cn';

const chipVariants = cva(
  'inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] leading-none whitespace-nowrap tabular',
  {
    variants: {
      tone: {
        neutral: 'bg-bg-hover text-text-muted',
        accent: 'bg-accent-soft text-accent',
        danger: 'bg-danger-soft text-danger',
        warning: 'bg-warning-soft text-warning',
        success: 'bg-success-soft text-success',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

interface ChipProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof chipVariants> {
  icon?: ReactNode;
}

/** A compact inline label: date, estimate, tag, status… */
export function Chip({ tone, icon, className, children, ...props }: ChipProps): ReactElement {
  return (
    <span className={cn(chipVariants({ tone }), className)} {...props}>
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      {children}
    </span>
  );
}
