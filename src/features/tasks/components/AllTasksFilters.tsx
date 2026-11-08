import { Search, X } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  defaultTaskFilter,
  isDefaultFilter,
  NO_GOAL_FILTER,
  TASK_STATUS_FILTERS,
  type TaskFilter,
} from '@/domain/tasks/filter';
import { DIFFICULTIES, TASK_SOURCES } from '@/domain/tasks/types';
import type { LogicalDate } from '@/domain/time';
import { Button } from '@/ui/Button';
import { NativeSelect, TextInput } from '@/ui/Input';
import { useGoalViews } from '../../goals/hooks';
import { useUsedTags } from '../hooks';
import { DateField } from './TaskFields';

interface AllTasksFiltersProps {
  filter: TaskFilter;
  onChange: (filter: TaskFilter) => void;
  today: LogicalDate;
}

/** The filter bar of the "All tasks" table: text, status, tag, difficulty, source, dates. */
export function AllTasksFilters({ filter, onChange, today }: AllTasksFiltersProps): ReactElement {
  const { t } = useTranslation('tasks');
  const tags = useUsedTags();
  const goals = useGoalViews() ?? [];
  const patch = (changes: Partial<TaskFilter>): void => {
    onChange({ ...filter, ...changes });
  };

  return (
    <div className="mb-4 flex flex-wrap items-end gap-2">
      <div className="relative min-w-52 flex-1">
        <Search
          size={14}
          strokeWidth={1.75}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-faint"
        />
        <TextInput
          value={filter.text}
          onChange={(event) => {
            patch({ text: event.target.value });
          }}
          aria-label={t('all.search')}
          placeholder={t('all.search')}
          className="pl-8"
        />
      </div>

      <NativeSelect
        aria-label={t('all.status_label')}
        value={filter.status}
        onChange={(event) => {
          patch({ status: event.target.value as TaskFilter['status'] });
        }}
      >
        {TASK_STATUS_FILTERS.map((status) => (
          <option key={status} value={status}>
            {t(`all.status_${status}`)}
          </option>
        ))}
      </NativeSelect>

      <NativeSelect
        aria-label={t('all.tag_label')}
        value={filter.tag ?? ''}
        onChange={(event) => {
          patch({ tag: event.target.value === '' ? null : event.target.value });
        }}
      >
        <option value="">{t('all.tag_any')}</option>
        {tags.map((tag) => (
          <option key={tag} value={tag}>
            #{tag}
          </option>
        ))}
      </NativeSelect>

      <NativeSelect
        aria-label={t('all.goal_label')}
        value={filter.goalId ?? ''}
        onChange={(event) => {
          patch({ goalId: event.target.value === '' ? null : event.target.value });
        }}
      >
        <option value="">{t('all.goal_any')}</option>
        <option value={NO_GOAL_FILTER}>{t('all.goal_none')}</option>
        {goals.map(({ goal }) => (
          <option key={goal.id} value={goal.id}>
            {goal.title}
          </option>
        ))}
      </NativeSelect>

      <NativeSelect
        aria-label={t('all.difficulty_label')}
        value={filter.difficulty ?? ''}
        onChange={(event) => {
          patch({
            difficulty:
              event.target.value === '' ? null : (event.target.value as TaskFilter['difficulty']),
          });
        }}
      >
        <option value="">{t('all.difficulty_any')}</option>
        {DIFFICULTIES.map((difficulty) => (
          <option key={difficulty} value={difficulty}>
            {t(`difficulty.${difficulty}`)}
          </option>
        ))}
      </NativeSelect>

      <NativeSelect
        aria-label={t('all.source_label')}
        value={filter.source ?? ''}
        onChange={(event) => {
          patch({
            source: event.target.value === '' ? null : (event.target.value as TaskFilter['source']),
          });
        }}
      >
        <option value="">{t('all.source_any')}</option>
        {TASK_SOURCES.map((source) => (
          <option key={source} value={source}>
            {t(`all.source_${source}`)}
          </option>
        ))}
      </NativeSelect>

      <div className="w-36">
        <DateField
          picker
          label={t('all.date_from')}
          placeholder={t('all.date_from')}
          today={today}
          value={filter.dateFrom}
          onChange={(date) => {
            patch({ dateFrom: date });
          }}
        />
      </div>
      <div className="w-36">
        <DateField
          picker
          label={t('all.date_to')}
          placeholder={t('all.date_to')}
          today={today}
          value={filter.dateTo}
          onChange={(date) => {
            patch({ dateTo: date });
          }}
        />
      </div>

      {!isDefaultFilter(filter) ? (
        <Button
          variant="ghost"
          onClick={() => {
            onChange(defaultTaskFilter());
          }}
        >
          <X size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('all.reset')}
        </Button>
      ) : null}
    </div>
  );
}
