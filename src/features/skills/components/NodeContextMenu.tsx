import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface ContextMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  tone?: 'default' | 'danger';
  /** Explains why an item is disabled. */
  hint?: string;
  onSelect: () => void;
}

interface NodeContextMenuProps {
  x: number;
  y: number;
  label: string;
  items: readonly ContextMenuItem[];
  onClose: () => void;
}

const MENU_WIDTH = 230;
const ITEM_HEIGHT = 32;

/**
 * A small right-click menu at the pointer. Closes on Esc, on an outside click, on scroll and
 * after an item is chosen; arrow keys move between items.
 */
export function NodeContextMenu({
  x,
  y,
  label,
  items,
  onClose,
}: NodeContextMenuProps): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const left = Math.min(x, window.innerWidth - MENU_WIDTH - 8);
  const top = Math.min(y, window.innerHeight - items.length * ITEM_HEIGHT - 16);

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const onPointerDown = (event: PointerEvent): void => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('wheel', onClose, { passive: true });
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('wheel', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  const move = (step: 1 | -1): void => {
    const buttons = [
      ...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
    ];
    if (buttons.length === 0) return;
    const index = buttons.findIndex((button) => button === document.activeElement);
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
  };

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      style={{ left, top, width: MENU_WIDTH }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          move(1);
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          move(-1);
        }
      }}
      className="fixed z-[70] rounded-lg border border-border bg-bg-overlay p-1 shadow-lg"
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          title={item.hint}
          onClick={() => {
            onClose();
            item.onSelect();
          }}
          className={cn(
            'flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] outline-none',
            'enabled:hover:bg-bg-hover enabled:focus-visible:bg-bg-hover disabled:opacity-45',
            item.tone === 'danger' ? 'text-danger' : 'text-text',
          )}
        >
          {item.icon ? <span className="shrink-0 text-text-faint">{item.icon}</span> : null}
          <span className="truncate">{item.label}</span>
        </button>
      ))}
    </div>
  );
}
