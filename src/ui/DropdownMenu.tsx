import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export const MenuRoot = RadixMenu.Root;
export const MenuTrigger = RadixMenu.Trigger;

export function MenuContent({
  className,
  children,
  ...props
}: ComponentProps<typeof RadixMenu.Content>): ReactElement {
  return (
    <RadixMenu.Portal>
      <RadixMenu.Content
        align="end"
        sideOffset={6}
        className={cn(
          'z-50 min-w-48 rounded-lg border border-border bg-bg-overlay p-1 shadow-lg outline-none',
          className,
        )}
        {...props}
      >
        {children}
      </RadixMenu.Content>
    </RadixMenu.Portal>
  );
}

interface MenuItemProps extends Omit<ComponentProps<typeof RadixMenu.Item>, 'children'> {
  icon?: ReactNode;
  shortcut?: string;
  tone?: 'default' | 'danger';
  children: ReactNode;
}

export function MenuItem({
  icon,
  shortcut,
  tone = 'default',
  className,
  children,
  ...props
}: MenuItemProps): ReactElement {
  return (
    <RadixMenu.Item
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
      {shortcut ? <span className="text-[11px] text-text-faint">{shortcut}</span> : null}
    </RadixMenu.Item>
  );
}

export function MenuSeparator(): ReactElement {
  return <RadixMenu.Separator className="my-1 h-px bg-border" />;
}
