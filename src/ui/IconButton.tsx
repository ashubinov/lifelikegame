import { cva, type VariantProps } from 'class-variance-authority';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Tooltip } from './Tooltip';

const iconButtonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center rounded-md transition-colors duration-(--motion-fast) ease-app',
    'disabled:pointer-events-none disabled:opacity-50',
  ],
  {
    variants: {
      variant: {
        ghost: 'text-text-muted hover:bg-bg-hover hover:text-text active:bg-bg-active',
        active: 'bg-accent-soft text-accent hover:bg-accent-soft',
        danger: 'text-text-muted hover:bg-danger hover:text-text-on-accent',
      },
      size: { sm: 'size-6', md: 'size-7', lg: 'size-8' },
    },
    defaultVariants: { variant: 'ghost', size: 'md' },
  },
);

export interface IconButtonProps
  extends
    Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'>,
    VariantProps<typeof iconButtonVariants> {
  /** Required: an icon alone is not an accessible name. Also used as the tooltip. */
  label: string;
  icon: ReactNode;
  shortcut?: string;
  /** Hide the tooltip (when the surrounding UI already shows the label). */
  noTooltip?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, shortcut, noTooltip, className, variant, size, type = 'button', ...props },
  ref,
) {
  return (
    <Tooltip content={noTooltip ? null : label} shortcut={shortcut}>
      <button
        ref={ref}
        type={type}
        aria-label={label}
        className={cn(iconButtonVariants({ variant, size }), className)}
        {...props}
      >
        {icon}
      </button>
    </Tooltip>
  );
});
