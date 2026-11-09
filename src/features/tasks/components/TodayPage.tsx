import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { TaskNode } from '@/domain/tasks/types';
import { EmptyState } from '@/ui/EmptyState';
import { useProgress } from '../../gamification/hooks';
import { HabitsToday } from '../../habits/components/HabitsToday';
import { useSetting } from '../../settings/hooks';
import { useTaskXp, useTodayView } from '../hooks';
import { useToday } from '../useToday';
import { QuickAddBar } from './QuickAddBar';
import { TaskList } from './TaskList';
import { TaskSection } from './TaskSection';
import { TasksTabs } from './TasksTabs';
import { TodayHeader } from './TodayHeader';
import { useLingering } from './useLingering';

const NONE: readonly TaskNode[] = [];

/** The daily planner: overdue, today's plan, and what was finished today. */
export function TodayPage(): ReactElement {
  const { t } = useTranslation('tasks');
  const today = useToday();
  const view = useTodayView();
  const progress = useProgress();
  const showDone = useSetting('tasks.show_completed_in_today');
  const capacity = useSetting('tasks.daily_capacity_minutes');

  const finished = view?.doneToday ?? NONE;
  const overdue = useLingering(view?.overdue ?? NONE, finished);
  const planned = useLingering(view?.today ?? NONE, finished);
  const xpById = useTaskXp(finished.map((task) => task.id));

  const nothingAtAll =
    view !== undefined && overdue.length === 0 && planned.length === 0 && finished.length === 0;
  const allDone =
    view !== undefined && planned.length === 0 && overdue.length === 0 && finished.length > 0;

  return (
    <div>
      <TasksTabs />
      <TodayHeader
        today={today}
        view={view}
        xpToday={progress?.xpToday ?? 0}
        capacityMinutes={capacity}
      />
      <QuickAddBar dateRule="setting" />

      {overdue.length > 0 ? (
        <TaskSection title={t('today.section_overdue')} count={overdue.length} tone="danger">
          <TaskList
            aria-label={t('today.section_overdue')}
            tasks={overdue}
            today={today}
            showDate
            sortable={false}
          />
        </TaskSection>
      ) : null}

      {nothingAtAll ? (
        <EmptyState title={t('today.empty_title')} hint={t('today.empty_hint')} />
      ) : (
        <TaskSection title={t('today.section_today')} count={planned.length}>
          {allDone ? (
            <p className="px-2 py-3 text-[13px] text-text-muted">
              <span className="text-text">{t('today.all_done_title')}.</span>{' '}
              {t('today.all_done_hint')}
            </p>
          ) : (
            <TaskList
              aria-label={t('today.section_today')}
              tasks={planned}
              today={today}
              showDate={false}
              sortable
            />
          )}
        </TaskSection>
      )}

      <HabitsToday />

      {showDone && finished.length > 0 ? (
        <TaskSection title={t('today.section_done')} count={finished.length} defaultCollapsed>
          <TaskList
            aria-label={t('today.section_done')}
            tasks={finished}
            today={today}
            showDate={false}
            sortable={false}
            xpById={xpById}
          />
        </TaskSection>
      ) : null}
    </div>
  );
}
