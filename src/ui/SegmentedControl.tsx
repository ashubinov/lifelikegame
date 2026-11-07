import * as ToggleGroup from '@radix-ui/react-toggle-group';
import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentOption<T>[];
  /** Accessible name of the group. */
  'aria-label': string;
  className?: string;
}

/** A single-choice control: always exactly one option selected. */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  className,
  'aria-label': ariaLabel,
}: SegmentedControlProps<T>): ReactElement {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      // Radix reports "" when the active item is pressed again; keep the selection instead.
      onValueChange={(next) => {
        if (next) onValueChange(next as T);
      }}
      aria-label={ariaLabel}
      className={cn('inline-flex rounded-md border border-border bg-bg-sunken p-0.5', className)}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className={cn(
            'rounded-sm px-3 py-1 text-[13px] text-text-muted transition-colors duration-(--motion-fast) ease-app',
            'hover:text-text data-[state=on]:bg-bg-elevated data-[state=on]:text-text data-[state=on]:shadow-sm',
          )}
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
