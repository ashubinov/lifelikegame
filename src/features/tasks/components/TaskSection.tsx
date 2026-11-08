import { ChevronRight } from 'lucide-react';
import { useId, useState, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface TaskSectionProps {
  title: string;
  count: number;
  /** Start collapsed (e.g. "Done today"). */
  defaultCollapsed?: boolean;
  /** Muted red accent for the overdue section. */
  tone?: 'default' | 'danger';
  children: ReactNode;
}

/** A titled, collapsible block of a list screen. */
export function TaskSection({
  title,
  count,
  defaultCollapsed = false,
  tone = 'default',
  children,
}: TaskSectionProps): ReactElement {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const bodyId = useId();

  return (
    <section className="mb-6">
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={bodyId}
        onClick={() => {
          setCollapsed((value) => !value);
        }}
        className={cn(
          'mb-1 flex items-center gap-1.5 rounded-md px-1 py-0.5 text-[12px] font-medium tracking-wider uppercase',
          'transition-colors duration-(--motion-fast) hover:text-text',
          tone === 'danger' ? 'text-danger' : 'text-text-faint',
        )}
      >
        <ChevronRight
          size={13}
          strokeWidth={2}
          className={cn('transition-transform duration-(--motion-fast)', !collapsed && 'rotate-90')}
        />
        {title}
        <span className="tabular text-text-faint">{count}</span>
      </button>
      <div id={bodyId} hidden={collapsed}>
        {children}
      </div>
    </section>
  );
}
