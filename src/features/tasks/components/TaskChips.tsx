import { Clock, CornerDownRight, ListChecks, Repeat, Repeat2 } from 'lucide-react';
import { memo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { DIFFICULTIES, subtaskProgress, type Difficulty, type Task } from '@/domain/tasks/types';
import { isDuePassed } from '@/domain/tasks/views';
import type { LogicalDate } from '@/domain/time';
import { cn } from '@/lib/cn';
import { Chip } from '@/ui/Chip';
import { Tooltip } from '@/ui/Tooltip';
import { useFormatters } from '@/ui/useFormatters';
import { useGoalRefs } from '../../goals/hooks';

/** Five slim bars, filled up to the task's difficulty (trivial = 1 … epic = 5). */
export function DifficultyBars({ difficulty }: { difficulty: Difficulty }): ReactElement {
  const { t } = useTranslation('tasks');
  const level = DIFFICULTIES.indexOf(difficulty) + 1;
  const name = t(`difficulty.${difficulty}`);
  return (
    <Tooltip content={t('row.difficulty_level', { name })}>
      <span
        role="img"
        aria-label={t('row.difficulty_level', { name })}
        className="flex items-end gap-px"
      >
        {DIFFICULTIES.map((_, index) => (
          <span
            key={index}
            aria-hidden="true"
            className={cn(
              'w-[3px] rounded-[1px]',
              index < level ? 'bg-text-muted' : 'bg-border-strong/60',
            )}
            style={{ height: 4 + index * 2 }}
          />
        ))}
      </span>
    </Tooltip>
  );
}

interface TaskChipsProps {
  task: Task;
  childTasks: readonly Task[];
  today: LogicalDate;
  /** Show the planned date (lists that are not already grouped by day). */
  showDate: boolean;
  /** Show the goal chip (a goal's own page already says which goal it is). */
  showGoal?: boolean;
  /** Real XP earned, for finished tasks. */
  xp?: number;
}

/** The compact metadata cluster on the right of a task row. */
export const TaskChips = memo(function TaskChips({
  task,
  childTasks,
  today,
  showDate,
  showGoal = true,
  xp,
}: TaskChipsProps): ReactElement {
  const { t } = useTranslation('tasks');
  const f = useFormatters();
  const progress = subtaskProgress(childTasks);
  const goal = useGoalRefs().get(task.goalId ?? '');
  const duePassed = isDuePassed(task, today);
  const overdueByPlan =
    task.scheduledDate !== null && task.scheduledDate < today && task.status === 'todo';

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {goal && showGoal ? (
        <Chip title={t('row.goal', { title: goal.title })} className="max-w-36">
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rounded-full bg-accent"
            style={goal.color ? { backgroundColor: goal.color } : undefined}
          />
          <span className="truncate">{goal.title}</span>
        </Chip>
      ) : null}
      {task.tags.slice(0, 2).map((tag) => (
        <Chip key={tag}>#{tag}</Chip>
      ))}
      {task.tags.length > 2 ? <Chip>+{task.tags.length - 2}</Chip> : null}

      {showDate && task.scheduledDate ? (
        <Chip
          tone={overdueByPlan ? 'danger' : 'neutral'}
          title={t('row.planned_for', { date: f.longDate(task.scheduledDate) })}
        >
          {f.relativeDay(task.scheduledDate, today)}
        </Chip>
      ) : null}

      {task.scheduledTime ? (
        <Chip tone="accent" icon={<Clock size={11} strokeWidth={1.75} />}>
          {f.clock(task.scheduledTime)}
        </Chip>
      ) : null}

      {task.recurrenceParentId !== null ? (
        <span
          role="img"
          aria-label={t('row.recurring')}
          title={t('row.recurring')}
          className="text-text-faint"
        >
          <Repeat size={12} strokeWidth={1.75} />
        </span>
      ) : null}

      {task.dueDate ? (
        <Chip
          tone={duePassed ? 'danger' : 'neutral'}
          title={t(duePassed ? 'row.due_passed' : 'row.due', { date: f.longDate(task.dueDate) })}
        >
          {t('quick_add.due_prefix', { date: f.relativeDay(task.dueDate, today) })}
        </Chip>
      ) : null}

      {task.estimateMinutes ? (
        <Chip title={t('row.estimate', { duration: f.duration(task.estimateMinutes) })}>
          {f.duration(task.estimateMinutes)}
        </Chip>
      ) : null}

      {progress.total > 0 ? (
        <Chip
          icon={<ListChecks size={11} strokeWidth={1.75} />}
          title={t('row.subtasks', { done: progress.done, total: progress.total })}
        >
          {progress.done}/{progress.total}
        </Chip>
      ) : null}

      {task.rolloverCount > 0 ? (
        <Chip
          tone={task.rolloverCount >= 3 ? 'warning' : 'neutral'}
          icon={<Repeat2 size={11} strokeWidth={1.75} />}
          title={t('row.rollover', { count: task.rolloverCount })}
        >
          {task.rolloverCount}
        </Chip>
      ) : null}

      {task.parentTaskId === null ? <DifficultyBars difficulty={task.difficulty} /> : null}

      {xp !== undefined && xp > 0 ? (
        <Chip tone="success" title={t('row.xp_earned', { xp })}>
          +{xp} XP
        </Chip>
      ) : null}
    </div>
  );
});

/** A small marker used to indent subtask rows. */
export function SubtaskMark(): ReactElement {
  return (
    <CornerDownRight
      size={13}
      strokeWidth={1.75}
      aria-hidden="true"
      className="shrink-0 text-text-faint"
    />
  );
}
