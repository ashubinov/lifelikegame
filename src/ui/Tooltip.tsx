import * as RadixTooltip from '@radix-ui/react-tooltip';
import type { ReactElement, ReactNode } from 'react';

export function TooltipProvider({ children }: { children: ReactNode }): ReactElement {
  return (
    <RadixTooltip.Provider delayDuration={400} skipDelayDuration={150}>
      {children}
    </RadixTooltip.Provider>
  );
}

interface TooltipProps {
  /** What the tooltip says. Falsy = no tooltip (handy for conditional hints). */
  content: ReactNode;
  children: ReactElement;
  side?: 'top' | 'right' | 'bottom' | 'left';
  /** Extra text shown after the label, e.g. a shortcut. */
  shortcut?: ReactNode;
}

export function Tooltip({
  content,
  children,
  side = 'bottom',
  shortcut,
}: TooltipProps): ReactElement {
  if (!content) return children;
  return (
    <RadixTooltip.Root>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          sideOffset={6}
          className="z-50 flex items-center gap-2 rounded-md border border-border bg-bg-overlay px-2 py-1 text-[12px] text-text shadow-md"
        >
          {content}
          {shortcut ? <span className="text-text-faint">{shortcut}</span> : null}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
