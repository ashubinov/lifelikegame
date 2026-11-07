import * as RadixSwitch from '@radix-ui/react-switch';
import type { ReactElement } from 'react';
import { cn } from '@/lib/cn';

interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  disabled?: boolean;
  className?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  className,
  ...props
}: SwitchProps): ReactElement {
  return (
    <RadixSwitch.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      className={cn(
        'relative h-5 w-9 shrink-0 rounded-full border border-border bg-bg-sunken transition-colors duration-(--motion-base) ease-app',
        'data-[state=checked]:border-transparent data-[state=checked]:bg-accent',
        'disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <RadixSwitch.Thumb
        className={cn(
          'block size-3.5 translate-x-0.5 rounded-full bg-text-muted transition-transform duration-(--motion-base) ease-app',
          'data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-text-on-accent',
        )}
      />
    </RadixSwitch.Root>
  );
}
