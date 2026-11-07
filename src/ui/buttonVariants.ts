import { cva } from 'class-variance-authority';

export const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap font-medium select-none',
    'rounded-md border transition-colors duration-(--motion-fast) ease-app',
    'disabled:pointer-events-none disabled:opacity-50',
  ],
  {
    variants: {
      variant: {
        primary:
          'border-transparent bg-accent text-text-on-accent hover:bg-accent-hover active:brightness-95',
        secondary: 'border-border bg-bg-elevated text-text hover:bg-bg-hover active:bg-bg-active',
        ghost:
          'border-transparent bg-transparent text-text-muted hover:bg-bg-hover hover:text-text active:bg-bg-active',
        danger:
          'border-transparent bg-danger-soft text-danger hover:bg-danger hover:text-text-on-accent active:brightness-95',
      },
      size: {
        sm: 'h-7 px-2.5 text-[12px]',
        md: 'h-8 px-3.5 text-[13px]',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);
