import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { BOARD_COLUMNS, boardColumn } from '@/domain/goals/filter';
import type { Area } from '@/domain/goals/types';
import type { GoalView } from '@/domain/goals/view';
import { GoalCard } from './GoalCard';

interface GoalBoardViewProps {
  /** Already filtered and sorted. */
  views: readonly GoalView[];
  areas: readonly Area[];
}

/** Columns by status: Active / Paused / Completed (docs/features/goals.md "Board"). */
export function GoalBoardView({ views, areas }: GoalBoardViewProps): ReactElement {
  const { t } = useTranslation('goals');
  const areasById = new Map(areas.map((area) => [area.id, area]));
  const titles = new Map(views.map((view) => [view.goal.id, view.goal.title]));

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {BOARD_COLUMNS.map((status) => {
        const cards = boardColumn(views, status);
        return (
          <section key={status} aria-label={t(`status_group.${status}`)} className="min-w-0">
            <h2 className="mb-2 flex items-center gap-2 px-1 text-[12px] font-medium tracking-wider text-text-faint uppercase">
              {t(`status_group.${status}`)}
              <span className="tabular font-normal">{cards.length}</span>
            </h2>
            <ul className="space-y-2.5">
              {cards.map((view) => (
                <li key={view.goal.id}>
                  <GoalCard
                    view={view}
                    variant="card"
                    area={view.goal.areaId ? areasById.get(view.goal.areaId) : undefined}
                    parentTitle={
                      view.goal.parentGoalId ? titles.get(view.goal.parentGoalId) : undefined
                    }
                  />
                </li>
              ))}
              {cards.length === 0 ? (
                <li className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-[12px] text-text-faint">
                  {t('board.empty')}
                </li>
              ) : null}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
