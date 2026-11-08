import { useRef, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface TabOption<T extends string> {
  value: T;
  label: ReactNode;
}

interface TabBarProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  tabs: readonly TabOption<T>[];
  /** Accessible name of the tab list. */
  'aria-label': string;
  /** Id prefix; panels use `${idPrefix}-panel-${value}`. */
  idPrefix: string;
  className?: string;
}

/**
 * A row of tabs for an in-page switch (the panel is rendered by the caller). Arrow keys, Home and
 * End move between tabs; only the selected tab is in the Tab order.
 */
export function TabBar<T extends string>({
  value,
  onValueChange,
  tabs,
  'aria-label': ariaLabel,
  idPrefix,
  className,
}: TabBarProps<T>): ReactElement {
  const listRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const index = tabs.findIndex((tab) => tab.value === value);
    const next = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = tabs[next];
    if (!target) return;
    onValueChange(target.value);
    listRef.current?.querySelector<HTMLElement>(`[data-tab="${target.value}"]`)?.focus();
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn(
        'flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border',
        className,
      )}
    >
      {tabs.map((tab) => {
        const selected = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${tab.value}`}
            data-tab={tab.value}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel-${tab.value}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              onValueChange(tab.value);
            }}
            className={cn(
              '-mb-px shrink-0 border-b-2 border-transparent px-3 pt-1 pb-2 text-[13px] text-text-muted',
              'transition-colors duration-(--motion-fast) ease-app hover:text-text',
              'aria-selected:border-accent aria-selected:text-text',
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
