import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/ui/EmptyState';
import { useFormatters } from '@/ui/useFormatters';
import { useUpcoming } from '../hooks';
import { useToday } from '../useToday';
import { QuickAddBar } from './QuickAddBar';
import { TaskList } from './TaskList';
import { TasksTabs } from './TasksTabs';

/** The next 14 days, grouped by day. */
export function UpcomingPage(): ReactElement {
  const { t } = useTranslation('tasks');
  const f = useFormatters();
  const today = useToday();
  const groups = useUpcoming();

  return (
    <div>
      <TasksTabs />
      <h1 className="mb-5 text-[24px] text-text">{t('upcoming.title')}</h1>
      <QuickAddBar dateRule="none" />

      {groups?.length === 0 ? (
        <EmptyState title={t('upcoming.empty_title')} hint={t('upcoming.empty_hint')} />
      ) : null}

      {groups?.map((group) => (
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
