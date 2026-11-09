import * as RadixContext from '@radix-ui/react-context-menu';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export const ContextRoot = RadixContext.Root;
export const ContextTrigger = RadixContext.Trigger;

export function ContextContent({
  className,
  children,
  ...props
}: ComponentProps<typeof RadixContext.Content>): ReactElement {
  return (
    <RadixContext.Portal>
      <RadixContext.Content
        className={cn(
          'z-50 min-w-48 rounded-lg border border-border bg-bg-overlay p-1 shadow-lg outline-none',
          className,
        )}
        {...props}
      >
        {children}
      </RadixContext.Content>
    </RadixContext.Portal>
  );
}

interface ContextItemProps extends Omit<ComponentProps<typeof RadixContext.Item>, 'children'> {
  icon?: ReactNode;
  tone?: 'default' | 'danger';
  children: ReactNode;
}

export function ContextItem({
  icon,
  tone = 'default',
  className,
  children,
  ...props
}: ContextItemProps): ReactElement {
  return (
    <RadixContext.Item
      className={cn(
        'flex h-8 cursor-default items-center gap-2.5 rounded-md px-2.5 text-[13px] outline-none select-none',
        'data-[disabled]:opacity-50 data-[highlighted]:bg-bg-hover',
        tone === 'danger' ? 'text-danger' : 'text-text',
        className,
      )}
      {...props}
    >
      {icon ? <span className="text-text-faint">{icon}</span> : null}
      <span className="flex-1 truncate">{children}</span>
    </RadixContext.Item>
  );
}

export function ContextSeparator(): ReactElement {
  return <RadixContext.Separator className="my-1 h-px bg-border" />;
}
