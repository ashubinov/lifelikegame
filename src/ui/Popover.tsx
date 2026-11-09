import * as RadixPopover from '@radix-ui/react-popover';
import type { ComponentPropsWithoutRef, ReactElement } from 'react';
import { cn } from '@/lib/cn';

export const Popover = RadixPopover.Root;
export const PopoverTrigger = RadixPopover.Trigger;
export const PopoverAnchor = RadixPopover.Anchor;

/** A small floating panel on the overlay surface; focus is trapped lightly and Esc closes it. */
export function PopoverContent({
  className,
  sideOffset = 6,
  ...props
}: ComponentPropsWithoutRef<typeof RadixPopover.Content>): ReactElement {
  return (
    <RadixPopover.Portal>
      <RadixPopover.Content
        sideOffset={sideOffset}
        collisionPadding={12}
        className={cn(
          'z-[70] rounded-lg border border-border bg-bg-overlay p-3 text-[13px] text-text shadow-lg outline-none',
          'page-enter',
          className,
        )}
        {...props}
      />
    </RadixPopover.Portal>
  );
}
