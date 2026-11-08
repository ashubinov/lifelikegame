import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { Goal, Milestone } from '@/domain/goals/types';
import type { TaskNode } from '@/domain/tasks/types';
import type { LogicalDate } from '@/domain/time';
import { cn } from '@/lib/cn';
import { EmptyState } from '@/ui/EmptyState';
import { useTaskXp } from '../../tasks/hooks';
import { QuickAddBar } from '../../tasks/components/QuickAddBar';
import { TaskList } from '../../tasks/components/TaskList';
import { useGoalMilestones, useGoalTasks } from '../hooks';

interface GoalTasksTabProps {
  goal: Goal;
  today: LogicalDate;
}

/** Open tasks first, then finished ones, each group keeping its manual order. */
function openFirst(tasks: readonly TaskNode[]): TaskNode[] {
  const open = tasks.filter((task) => task.status !== 'done');
  const done = tasks.filter((task) => task.status === 'done');
  return [...open, ...done];
}

/** Every task of the goal, grouped by milestone plus "Without milestone" (goals.md "Tasks"). */
export function GoalTasksTab({ goal, today }: GoalTasksTabProps): ReactElement {
  const { t } = useTranslation(['goals', 'tasks']);
  const tasks = useGoalTasks(goal.id);
  const milestones = useGoalMilestones(goal.id);
  const doneIds = (tasks ?? []).filter((task) => task.status === 'done').map((task) => task.id);
  const xpById = useTaskXp(doneIds);

  const groups: { key: string; title: string; milestone: Milestone | null; tasks: TaskNode[] }[] =
    [];
  for (const milestone of milestones) {
    const list = (tasks ?? []).filter((task) => task.milestoneId === milestone.id);
    if (list.length > 0) {
      groups.push({ key: milestone.id, title: milestone.title, milestone, tasks: openFirst(list) });
    }
  }
  const known = new Set(milestones.map((milestone) => milestone.id));
  const loose = (tasks ?? []).filter(
    (task) => task.milestoneId === null || !known.has(task.milestoneId),
  );
  if (loose.length > 0) {
    groups.push({
      key: 'none',
      title: t('goals:tasks_tab.no_milestone'),
      milestone: null,
      tasks: openFirst(loose),
    });
  }

  return (
    <div>
      <QuickAddBar dateRule="none" goalId={goal.id} />

      {tasks !== undefined && groups.length === 0 ? (
        <EmptyState
          title={t('goals:tasks_tab.empty_title')}
          hint={t('goals:tasks_tab.empty_hint')}
        />
      ) : null}

      <div className="space-y-6">
        {groups.map((group) => {
          const done = group.tasks.filter((task) => task.status === 'done').length;
          return (
            <section key={group.key} aria-label={group.title}>
              <h3
                className={cn(
                  'mb-1 flex items-center gap-2 px-2 text-[12px] font-medium tracking-wider uppercase',
                  group.milestone?.status === 'done' ? 'text-success' : 'text-text-faint',
                )}
              >
                {group.title}
                <span className="tabular font-normal">
                  {done}/{group.tasks.length}
                </span>
              </h3>
              <TaskList
                aria-label={group.title}
                tasks={group.tasks}
                today={today}
                showDate
                showGoal={false}
                sortable={false}
                xpById={xpById}
              />
            </section>
          );
        })}
      </div>
    </div>
  );
}
