import * as RadixDialog from '@radix-ui/react-dialog';
import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Accessible title (visually hidden unless `showTitle`). */
  title: string;
  description?: string;
  showTitle?: boolean;
  children: ReactNode;
  className?: string;
  overlayClassName?: string;
}

/**
 * A modal dialog on Radix: focus trap, Esc to close, restores focus. Styling stays on tokens;
 * callers pass `className` for the panel (the level-up overlay is wider and centred).
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  showTitle = false,
  children,
  className,
  overlayClassName,
}: DialogProps): ReactElement {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay
          className={cn(
            'overlay-enter fixed inset-0 z-[60] bg-black/50 backdrop-blur-[3px]',
            overlayClassName,
          )}
        />
        <RadixDialog.Content
          className={cn(
            'page-enter fixed top-1/2 left-1/2 z-[61] w-[420px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2',
            'rounded-xl border border-border bg-bg-overlay p-5 shadow-lg outline-none',
            className,
          )}
        >
          <RadixDialog.Title className={showTitle ? 'mb-1 text-[16px] text-text' : 'sr-only'}>
            {title}
          </RadixDialog.Title>
          {description ? (
            <RadixDialog.Description className="mb-4 text-[13px] text-text-muted">
              {description}
            </RadixDialog.Description>
          ) : (
            <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
          )}
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
