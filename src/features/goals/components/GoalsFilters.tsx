import { Search, X } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  GOAL_SORTS,
  GOAL_STATUS_FILTERS,
  NO_AREA,
  isDefaultFilter,
  type GoalSort,
  type GoalStatusFilter,
} from '@/domain/goals/filter';
import type { Area } from '@/domain/goals/types';
import type { Priority } from '@/domain/tasks/types';
import { NativeSelect, TextInput } from '@/ui/Input';
import { Button } from '@/ui/Button';
import { useGoalsUi } from '../store';

interface GoalsFiltersProps {
  areas: readonly Area[];
  sort: GoalSort;
  onSortChange: (sort: GoalSort) => void;
  /** How many goals pass the filter, for the screen-reader summary. */
  count: number;
}

const PRIORITIES: readonly Priority[] = [3, 2, 1, 0];

/** Area, status, priority, deadline and source filters plus the sort order (goals.md "Filters"). */
export function GoalsFilters({
  areas,
  sort,
  onSortChange,
  count,
}: GoalsFiltersProps): ReactElement {
  const { t } = useTranslation(['goals', 'tasks']);
  const filter = useGoalsUi((state) => state.filter);
  const setFilter = useGoalsUi((state) => state.setFilter);
  const resetFilter = useGoalsUi((state) => state.resetFilter);

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2" role="search">
      <span className="relative">
        <Search
          size={14}
          strokeWidth={1.75}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-faint"
        />
        <TextInput
          type="search"
          value={filter.text}
          onChange={(event) => {
            setFilter({ text: event.target.value });
          }}
          aria-label={t('goals:filters.search')}
          placeholder={t('goals:filters.search')}
          className="w-44 pl-8"
        />
      </span>

      <NativeSelect
        aria-label={t('goals:filters.area')}
        value={filter.areaId ?? ''}
        onChange={(event) => {
          setFilter({ areaId: event.target.value === '' ? null : event.target.value });
        }}
      >
        <option value="">{t('goals:filters.area_any')}</option>
        {areas.map((area) => (
          <option key={area.id} value={area.id}>
            {area.name}
          </option>
        ))}
        <option value={NO_AREA}>{t('goals:filters.area_none')}</option>
      </NativeSelect>

      <NativeSelect
        aria-label={t('goals:filters.status')}
        value={filter.status}
        onChange={(event) => {
          setFilter({ status: event.target.value as GoalStatusFilter });
        }}
      >
        {GOAL_STATUS_FILTERS.map((status) => (
          <option key={status} value={status}>
            {status === 'current' || status === 'all'
              ? t(`goals:filters.status_${status}`)
              : t(`goals:status.${status}`)}
          </option>
        ))}
      </NativeSelect>

      <NativeSelect
        aria-label={t('goals:filters.priority')}
        value={filter.priority === null ? '' : String(filter.priority)}
        onChange={(event) => {
          setFilter({
            priority: event.target.value === '' ? null : (Number(event.target.value) as Priority),
          });
        }}
      >
        <option value="">{t('goals:filters.priority_any')}</option>
        {PRIORITIES.map((priority) => (
          <option key={priority} value={priority}>
            {t(`tasks:priority.p${priority}`)}
          </option>
        ))}
      </NativeSelect>

      <NativeSelect
        aria-label={t('goals:filters.deadline')}
        value={filter.hasDeadline === null ? '' : filter.hasDeadline ? 'yes' : 'no'}
        onChange={(event) => {
          const value = event.target.value;
          setFilter({ hasDeadline: value === '' ? null : value === 'yes' });
        }}
      >
        <option value="">{t('goals:filters.deadline_any')}</option>
        <option value="yes">{t('goals:filters.deadline_yes')}</option>
        <option value="no">{t('goals:filters.deadline_no')}</option>
      </NativeSelect>

      <NativeSelect
        aria-label={t('goals:filters.source')}
        value={filter.source ?? ''}
        onChange={(event) => {
          const value = event.target.value;
          setFilter({ source: value === 'user' || value === 'ai' ? value : null });
        }}
      >
        <option value="">{t('goals:filters.source_any')}</option>
        <option value="user">{t('goals:filters.source_user')}</option>
        <option value="ai">{t('goals:filters.source_ai')}</option>
      </NativeSelect>

      <NativeSelect
        aria-label={t('goals:sort.label')}
        value={sort}
        onChange={(event) => {
          onSortChange(event.target.value as GoalSort);
        }}
        className="ml-auto"
      >
        {GOAL_SORTS.map((value) => (
          <option key={value} value={value}>
            {t('goals:sort.by', { name: t(`goals:sort.${value}`) })}
          </option>
        ))}
      </NativeSelect>

      {!isDefaultFilter(filter) ? (
        <Button variant="ghost" size="sm" onClick={resetFilter}>
          <X size={13} strokeWidth={1.75} aria-hidden="true" />
          {t('goals:filters.reset')}
        </Button>
      ) : null}

      <span role="status" className="sr-only">
        {t('goals:filters.count', { count })}
      </span>
    </div>
  );
}
