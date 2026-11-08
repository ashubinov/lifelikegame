import { Link } from '@tanstack/react-router';
import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { flattenTree } from '@/domain/goals/tree';
import type { Task } from '@/domain/tasks/types';
import { NativeSelect } from '@/ui/Input';
import { taskActions } from '../../tasks/actions';
import { useGoalMilestones, useGoalsSnapshot, useLinkableGoals } from '../hooks';

/**
 * The goal and milestone of a task, as two linked selects (goals.md: "Task ↔ goal/milestone
 * linking in … the detail sheet"). Picking a goal clears a milestone that belongs to another goal.
 */
export function GoalPicker({ task }: { task: Task }): ReactElement {
  const { t } = useTranslation('goals');
  const snapshot = useGoalsSnapshot();
  const linkable = useLinkableGoals();
  const milestones = useGoalMilestones(task.goalId ?? '');

  // Goals in hierarchy order, indented; the current goal stays selectable even if it is finished.
  const options = useMemo(() => {
    const all = snapshot?.goals ?? [];
    const allowed = new Set(linkable.map((goal) => goal.id));
    if (task.goalId) allowed.add(task.goalId);
    return flattenTree(all)
      .filter((entry) => allowed.has(entry.item.id))
      .map((entry) => ({ goal: entry.item, depth: entry.depth }));
  }, [snapshot, linkable, task.goalId]);

  const currentGoal = task.goalId
    ? snapshot?.goals.find((goal) => goal.id === task.goalId)
    : undefined;
  const selectable = milestones.filter(
    (milestone) => milestone.status === 'open' || milestone.id === task.milestoneId,
  );

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-[12px] text-text-muted">{t('picker.goal')}</span>
        <NativeSelect
          value={task.goalId ?? ''}
          onChange={(event) => {
            void taskActions.update(task.id, {
              goalId: event.target.value === '' ? null : event.target.value,
            });
          }}
          className="w-full"
        >
          <option value="">{t('picker.no_goal')}</option>
          {options.map(({ goal, depth }) => (
            <option key={goal.id} value={goal.id}>
              {`${'– '.repeat(depth)}${goal.title}`}
            </option>
          ))}
        </NativeSelect>
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-[12px] text-text-muted">{t('picker.milestone')}</span>
        <NativeSelect
          value={task.milestoneId ?? ''}
          disabled={task.goalId === null}
          onChange={(event) => {
            void taskActions.update(task.id, {
              milestoneId: event.target.value === '' ? null : event.target.value,
            });
          }}
          className="w-full"
        >
          <option value="">{t('picker.no_milestone')}</option>
          {selectable.map((milestone) => (
            <option key={milestone.id} value={milestone.id}>
              {milestone.title}
            </option>
          ))}
        </NativeSelect>
      </label>

      {currentGoal ? (
        <Link
          to="/goals/$goalId"
          params={{ goalId: currentGoal.id }}
          className="self-start text-[12px] text-accent hover:underline"
        >
          {t('picker.open_goal')}
        </Link>
      ) : null}
    </div>
  );
}
