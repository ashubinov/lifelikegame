import { forwardRef, type MouseEvent } from 'react';
import { cn } from '@/lib/cn';

interface CheckboxProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Required accessible name (e.g. the task title). */
  label: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * The round checkbox used for tasks. The tick draws itself with a CSS transition (so it
 * animates when toggled but not when a row merely mounts) and is quiet by design.
 */
export const Checkbox = forwardRef<HTMLButtonElement, CheckboxProps>(function Checkbox(
  { checked, onCheckedChange, label, disabled, size = 'md', className },
  ref,
) {
  const onClick = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    onCheckedChange(!checked);
  };
  return (
    <button
      ref={ref}
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border text-text-on-accent',
        'transition-[background-color,border-color,box-shadow] duration-(--motion-base) ease-app',
        'border-border-strong bg-transparent hover:border-accent hover:shadow-[0_0_0_3px_var(--accent-soft)]',
        'aria-checked:border-accent aria-checked:bg-accent',
        'disabled:pointer-events-none disabled:opacity-50',
        size === 'sm' ? 'size-4' : 'size-[18px]',
        className,
      )}
    >
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-full p-[2px]"
        aria-hidden="true"
      >
        <path d="M3.5 8.5l3 3 6-6.5" className="check-mark" />
      </svg>
    </button>
  );
});
