import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_TASK_SORT,
  defaultTaskFilter,
  type TaskFilter,
  type TaskSort,
  type TaskSortKey,
} from '@/domain/tasks/filter';
import type { TaskNode } from '@/domain/tasks/types';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { useFormatters } from '@/ui/useFormatters';
import { rememberXpOrigin } from '../../gamification/xpOrigin';
import { taskActions } from '../actions';
import { useAllTasks } from '../hooks';
import { useTasksUi } from '../store';
import { useToday } from '../useToday';
import { AllTasksFilters } from './AllTasksFilters';
import { SavedViews } from './SavedViews';
import { DifficultyBars } from './TaskChips';
import { TasksTabs } from './TasksTabs';

const PAGE_SIZE = 200;

interface HeaderProps {
  label: string;
  sortKey?: TaskSortKey;
  sort: TaskSort;
  onSort: (key: TaskSortKey) => void;
  className?: string;
}

function HeaderCell({ label, sortKey, sort, onSort, className }: HeaderProps): ReactElement {
  const { t } = useTranslation('tasks');
  const active = sortKey !== undefined && sort.key === sortKey;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
      className={cn('px-2 py-2 text-left text-[12px] font-medium text-text-faint', className)}
    >
      {sortKey ? (
        <button
          type="button"
          title={t('all.sort_by', { column: label })}
          onClick={() => {
            onSort(sortKey);
          }}
          className="inline-flex items-center gap-1 rounded-sm transition-colors hover:text-text"
        >
          {label}
          {active ? (
            sort.direction === 'asc' ? (
              <ArrowUp size={12} strokeWidth={2} />
            ) : (
              <ArrowDown size={12} strokeWidth={2} />
            )
          ) : null}
        </button>
      ) : (
        label
      )}
    </th>
  );
}

function StatusChip({ task }: { task: TaskNode }): ReactElement {
  const { t } = useTranslation('tasks');
  return (
    <Chip
      tone={task.status === 'done' ? 'success' : task.status === 'cancelled' ? 'danger' : 'neutral'}
    >
      {t(`status.${task.status}`)}
    </Chip>
  );
}

/** Every task, filterable and sortable, with saved views (docs/features/today-and-tasks.md). */
export function AllTasksPage(): ReactElement {
  const { t } = useTranslation('tasks');
  const f = useFormatters();
  const today = useToday();
  const openDetail = useTasksUi((state) => state.openDetail);

  const [filter, setFilter] = useState<TaskFilter>(defaultTaskFilter);
  const [sort, setSort] = useState<TaskSort>(DEFAULT_TASK_SORT);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const tasks = useAllTasks(filter, sort);

  const changeFilter = (next: TaskFilter): void => {
    setFilter(next);
    setLimit(PAGE_SIZE);
  };
  const changeSort = (key: TaskSortKey): void => {
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: key === 'created' || key === 'completed' ? 'desc' : 'asc' },
    );
  };

  const shown = tasks?.slice(0, limit) ?? [];

  return (
    <div>
      <TasksTabs />
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h1 className="text-[24px] text-text">{t('all.title')}</h1>
        {tasks ? (
          <span className="tabular text-[13px] text-text-muted">
            {t('all.count', { count: tasks.length })}
          </span>
        ) : null}
      </div>

      <AllTasksFilters filter={filter} onChange={changeFilter} today={today} />
      <SavedViews filter={filter} onApply={changeFilter} />

      {tasks?.length === 0 ? (
        <EmptyState title={t('all.empty_title')} hint={t('all.empty_hint')} />
      ) : null}

      {shown.length > 0 ? (
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full border-collapse text-[13px]">
            <thead className="border-b border-border bg-bg-elevated">
              <tr>
                <th className="w-9 px-2" aria-hidden="true" />
                <HeaderCell
                  label={t('all.col_title')}
                  sortKey="title"
                  sort={sort}
                  onSort={changeSort}
                />
                <HeaderCell
                  label={t('all.col_date')}
                  sortKey="scheduled"
                  sort={sort}
                  onSort={changeSort}
                  className="w-32"
                />
                <HeaderCell
                  label={t('all.col_difficulty')}
                  sortKey="difficulty"
                  sort={sort}
                  onSort={changeSort}
                  className="w-28"
                />
                <HeaderCell
                  label={t('all.col_tags')}
                  sort={sort}
                  onSort={changeSort}
                  className="w-40"
                />
                <HeaderCell
                  label={t('all.col_status')}
                  sort={sort}
                  onSort={changeSort}
                  className="w-32"
                />
              </tr>
            </thead>
            <tbody>
              {shown.map((task) => (
                <tr
                  key={task.id}
                  data-all-row={task.id}
                  className="group border-b border-border last:border-b-0 hover:bg-bg-hover/60"
                >
                  <td className="px-2 py-1.5">
                    <Checkbox
                      size="sm"
                      checked={task.status === 'done'}
                      label={t(task.status === 'done' ? 'row.reopen' : 'row.complete')}
                      onCheckedChange={() => {
                        if (task.status !== 'done') {
                          rememberXpOrigin(
                            task.id,
                            document.querySelector(
                              `tr[data-all-row="${task.id}"] [role="checkbox"]`,
                            ),
                          );
                        }
                        void taskActions.toggle(task.id);
                      }}
                    />
                  </td>
                  <td className="max-w-0 px-2 py-1.5">
                    <Button
                      variant="ghost"
                      onClick={() => {
                        openDetail(task.id);
                      }}
                      className={cn(
                        'h-auto w-full justify-start px-1 py-0.5 text-left text-[13px] font-normal',
                        task.status === 'done' && 'text-text-faint line-through',
                      )}
                    >
                      <span className="truncate">{task.title}</span>
                    </Button>
                  </td>
                  <td className="px-2 py-1.5 text-text-muted">
                    {task.scheduledDate ? f.relativeDay(task.scheduledDate, today) : '—'}
                  </td>
                  <td className="px-2 py-1.5">
                    <span className="inline-flex items-center gap-2 text-text-muted">
                      <DifficultyBars difficulty={task.difficulty} />
                      {t(`difficulty.${task.difficulty}`)}
                    </span>
                  </td>
                  <td className="px-2 py-1.5">
                    <span className="flex flex-wrap gap-1">
                      {task.tags.map((tag) => (
                        <Chip key={tag}>#{tag}</Chip>
                      ))}
                    </span>
                  </td>
                  <td className="px-2 py-1.5">
                    <StatusChip task={task} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tasks && tasks.length > limit ? (
        <div className="mt-3 flex justify-center">
          <Button
            onClick={() => {
              setLimit((value) => value + PAGE_SIZE);
            }}
          >
            {t('all.show_more')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
