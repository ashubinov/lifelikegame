import { Draggable } from '@fullcalendar/interaction';
import { GripVertical } from 'lucide-react';
import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { buildUnscheduled, untimedOn } from '@/domain/tasks/views';
import type { TaskNode } from '@/domain/tasks/types';
import type { LogicalDate } from '@/domain/time';
import { Chip } from '@/ui/Chip';
import { useFormatters } from '@/ui/useFormatters';
import { useTasksOverview } from '../../tasks/hooks';
import { useTasksUi } from '../../tasks/store';

/**
 * The calendar's side list: tasks without a date (inbox and goal tasks) and, in the day view, the
 * day's tasks that have no time yet. Drag any of them onto the grid to schedule or time-block it.
 */
export function UnscheduledPanel({ day }: { day: LogicalDate | null }): ReactElement {
  const { t } = useTranslation('calendar');
  const overview = useTasksOverview();
  const listRef = useRef<HTMLDivElement>(null);

  const undated = useMemo(() => buildUnscheduled(overview?.open ?? []), [overview]);
  const untimed = useMemo(() => (day ? untimedOn(overview?.open ?? [], day) : []), [overview, day]);

  // FullCalendar's Draggable turns every [data-unscheduled-task] inside the list into a drag source.
  useEffect(() => {
    const element = listRef.current;
    if (!element) return undefined;
    const draggable = new Draggable(element, {
      itemSelector: '[data-unscheduled-task]',
      eventData: (item) => ({ title: item.dataset.title ?? '', create: false }),
    });
    return () => {
      draggable.destroy();
    };
  }, []);

  return (
    <aside
      aria-label={t('unscheduled.title')}
      className="flex w-64 shrink-0 flex-col rounded-lg border border-border bg-bg-elevated"
    >
      <div className="border-b border-border px-3 py-2.5">
        <h2 className="text-[13px] font-medium text-text">{t('unscheduled.title')}</h2>
        <p className="mt-0.5 text-[11px] text-text-faint">{t('unscheduled.hint')}</p>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-2">
        {untimed.length > 0 ? <Group title={t('unscheduled.untimed')} tasks={untimed} /> : null}
        <Group
          title={t('unscheduled.undated')}
          tasks={undated}
          empty={untimed.length === 0 ? t('unscheduled.empty') : undefined}
        />
      </div>
    </aside>
  );
}

function Group({
  title,
  tasks,
  empty,
}: {
  title: string;
  tasks: readonly TaskNode[];
  empty?: string;
}): ReactElement | null {
  if (tasks.length === 0 && !empty) return null;
  return (
    <section className="mb-3 last:mb-0">
      <h3 className="mb-1 px-1 text-[11px] font-medium tracking-wider text-text-faint uppercase">
        {title}
        <span className="tabular ml-1.5">{tasks.length}</span>
      </h3>
      {tasks.length === 0 ? <p className="px-1 text-[12px] text-text-muted">{empty}</p> : null}
      <ul className="flex flex-col gap-1">
        {tasks.map((task) => (
          <Item key={task.id} task={task} />
        ))}
      </ul>
    </section>
  );
}

function Item({ task }: { task: TaskNode }): ReactElement {
  const f = useFormatters();
  const openDetail = useTasksUi((state) => state.openDetail);
  return (
    <li
      data-unscheduled-task=""
      data-task-id={task.id}
      data-title={task.title}
      className="group flex cursor-grab items-center gap-1.5 rounded-md border border-border bg-bg px-2 py-1.5 text-[12px] text-text hover:border-border-strong active:cursor-grabbing"
    >
      <GripVertical
        size={12}
        strokeWidth={1.75}
        aria-hidden="true"
        className="shrink-0 text-text-faint"
      />
      <button
        type="button"
        onClick={() => {
          openDetail(task.id);
        }}
        className="min-w-0 flex-1 truncate text-left hover:text-accent"
      >
        {task.title}
      </button>
      {task.estimateMinutes ? <Chip>{f.duration(task.estimateMinutes)}</Chip> : null}
    </li>
  );
}
