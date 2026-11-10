import { ChevronDown, ChevronRight, Plus, Shield, Sparkles } from 'lucide-react';
import { useMemo, useRef, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { addDays } from '@/domain/time';
import { cn } from '@/lib/cn';
import { useRowDrag } from '@/lib/useRowDrag';
import { Button } from '@/ui/Button';
import { aiEntries } from '../../ai/entries';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { Tooltip } from '@/ui/Tooltip';
import { useFormatters } from '@/ui/useFormatters';
import { useToday } from '../../tasks/useToday';
import { habitActions } from '../actions';
import { useHabitsSnapshot } from '../hooks';
import { useHabitsUi } from '../store';
import { HabitFormDialog } from './HabitFormDialog';
import { HABIT_GRID, HabitRow, type HabitRowDrag } from './HabitRow';

/** Today and the seven days before it: exactly the default backfill window. */
export const GRID_DAYS = 8;

/** The Habits screen: the week grid (docs/features/habits.md "Habits page"). */
export function HabitsPage(): ReactElement {
  const { t } = useTranslation('habits');
  const f = useFormatters();
  const today = useToday();
  const snapshot = useHabitsSnapshot();
  const openCreate = useHabitsUi((state) => state.openCreate);
  const showArchived = useHabitsUi((state) => state.showArchived);
  const toggleArchived = useHabitsUi((state) => state.toggleArchived);
  const listRef = useRef<HTMLDivElement>(null);

  const days = useMemo(
    () => Array.from({ length: GRID_DAYS }, (_, index) => addDays(today, index - (GRID_DAYS - 1))),
    [today],
  );
  const views = useMemo(() => snapshot?.views ?? [], [snapshot]);
  const archived = snapshot?.archived ?? [];

  const { drag, onGripPointerDown, onGripPointerMove, onGripPointerEnd } = useRowDrag(
    listRef,
    (id, targetIndex) => {
      void habitActions.reorder(
        views.map((view) => ({ id: view.habit.id, sortOrder: view.habit.sortOrder })),
        id,
        targetIndex,
      );
    },
  );
  const dragFor = (id: string): HabitRowDrag => ({
    dragging: drag?.id === id,
    dropBefore: drag !== null && drag.id !== id && drag.dropBeforeId === id,
    offsetY: drag?.id === id ? drag.offsetY : 0,
    onGripPointerDown,
    onGripPointerMove,
    onGripPointerEnd,
  });

  const empty = snapshot !== undefined && views.length === 0 && archived.length === 0;

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="text-[24px] text-text">{t('page.title')}</h1>
        {snapshot ? (
          <Tooltip content={t('page.freezes_hint')}>
            <span>
              <Chip tone="neutral" icon={<Shield size={12} strokeWidth={1.75} />}>
                {t('page.freezes', { count: snapshot.freezeTokens })}
              </Chip>
            </span>
          </Tooltip>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              void aiEntries.suggestHabits();
            }}
          >
            <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('page.ai')}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              openCreate();
            }}
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            {t('page.new')}
          </Button>
        </div>
      </header>

      {empty ? (
        <EmptyState
          title={t('page.empty_title')}
          hint={t('page.empty_hint')}
          action={
            <Button
              variant="primary"
              onClick={() => {
                openCreate();
              }}
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              {t('page.new')}
            </Button>
          }
        />
      ) : (
        <div className="overflow-x-auto">
          <div role="table" aria-label={t('page.title')} className="min-w-[760px]">
            <div
              role="row"
              className={cn(
                HABIT_GRID,
                'border-b border-border pb-1.5 text-[11px] tracking-wide text-text-faint uppercase',
              )}
            >
              <span role="columnheader">{t('page.col_habit')}</span>
              {days.map((date) => (
                <span
                  role="columnheader"
                  key={date}
                  className={cn('text-center leading-tight', date === today && 'text-accent')}
                >
                  <span className="block">{f.weekdayShort(date)}</span>
                  <span className="tabular block text-[12px] normal-case">
                    {date.slice(8, 10).replace(/^0/, '')}
                  </span>
                </span>
              ))}
              <span role="columnheader" className="text-right">
                {t('page.col_streak')}
              </span>
              <span role="columnheader" className="text-right">
                {t('page.col_best')}
              </span>
              <span role="columnheader" className="text-right">
                {t('page.col_rate')}
              </span>
            </div>

            <div ref={listRef} role="rowgroup" data-sort-container="">
              {views.map((view) => (
                <HabitRow
                  key={view.habit.id}
                  view={view}
                  days={days}
                  today={today}
                  drag={dragFor(view.habit.id)}
                />
              ))}
            </div>

            {archived.length > 0 ? (
              <div className="mt-6">
                <button
                  type="button"
                  onClick={toggleArchived}
                  aria-expanded={showArchived}
                  className="mb-1 flex items-center gap-1 text-[12px] font-medium tracking-wider text-text-faint uppercase hover:text-text-muted"
                >
                  {showArchived ? (
                    <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
                  )}
                  {t('page.archived', { count: archived.length })}
                </button>
                {showArchived ? (
                  <div role="rowgroup">
                    {archived.map((view) => (
                      <HabitRow key={view.habit.id} view={view} days={days} today={today} />
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      )}

      <HabitFormDialog />
    </div>
  );
}
