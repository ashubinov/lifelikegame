import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { groupUpcoming } from '@/domain/tasks/views';
import { EmptyState } from '@/ui/EmptyState';
import { useFormatters } from '@/ui/useFormatters';
import { useTasksOverview } from '../../tasks/hooks';
import { TaskList } from '../../tasks/components/TaskList';
import { useToday } from '../../tasks/useToday';

export const AGENDA_DAYS = 30;

/** The next 30 days as a plain list, grouped by day (docs/features/calendar.md "Agenda"). */
export function AgendaView(): ReactElement {
  const { t } = useTranslation('calendar');
  const f = useFormatters();
  const today = useToday();
  const overview = useTasksOverview();
  const groups = useMemo(
    () => groupUpcoming(overview?.open ?? [], today, AGENDA_DAYS, true),
    [overview, today],
  );

  if (overview && groups.length === 0) {
    return <EmptyState title={t('agenda.empty_title')} hint={t('agenda.empty_hint')} />;
  }

  return (
    <div className="max-w-3xl">
      {groups.map((group) => (
        <section key={group.date} className="mb-6">
          <h2 className="mb-1 px-1 text-[12px] font-medium tracking-wider text-text-faint uppercase">
            {f.capitalize(f.relativeDay(group.date, today))}
            <span className="ml-2 font-normal tracking-normal normal-case">
              {f.longDate(group.date)}
            </span>
          </h2>
          <TaskList
            aria-label={f.longDate(group.date)}
            tasks={group.tasks}
            today={today}
            showDate={false}
            sortable={false}
          />
        </section>
      ))}
    </div>
  );
}
