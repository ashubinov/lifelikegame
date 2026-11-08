import { GripVertical, ListChecks, Pencil, Trash2 } from 'lucide-react';
import { useCallback, useRef, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { milestoneXp } from '@/domain/gamification/goals';
import type { Goal, Milestone } from '@/domain/goals/types';
import { milestoneTaskProgress } from '@/domain/goals/view';
import type { LogicalDate } from '@/domain/time';
import { cn } from '@/lib/cn';
import { useRowDrag } from '@/lib/useRowDrag';
import { Checkbox } from '@/ui/Checkbox';
import { Chip } from '@/ui/Chip';
import { IconButton } from '@/ui/IconButton';
import { TextInput } from '@/ui/Input';
import { useFormatters } from '@/ui/useFormatters';
import { rememberXpOrigin } from '../../gamification/xpOrigin';
import { useSetting } from '../../settings/hooks';
import { goalActions } from '../actions';
import { useGoalMilestones, useGoalsSnapshot } from '../hooks';
import { MilestoneDialog } from './MilestoneDialog';

interface MilestonesTabProps {
  goal: Goal;
  today: LogicalDate;
}

/** The ordered checklist of checkpoints, drag to reorder (docs/features/goals.md "Milestones"). */
export function MilestonesTab({ goal, today }: MilestonesTabProps): ReactElement {
  const { t } = useTranslation('goals');
  const milestones = useGoalMilestones(goal.id);
  const snapshot = useGoalsSnapshot();
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState<Milestone | null>(null);
  const containerRef = useRef<HTMLUListElement>(null);

  const onDrop = useCallback(
    (id: string, targetIndex: number) => {
      void goalActions.reorderMilestone(
        goal.id,
        milestones.map((m) => ({ id: m.id, sortOrder: m.sortOrder })),
        id,
        targetIndex,
      );
    },
    [goal.id, milestones],
  );
  const { drag, onGripPointerDown, onGripPointerMove, onGripPointerEnd } = useRowDrag(
    containerRef,
    onDrop,
  );

  const add = async (): Promise<void> => {
    const text = title.trim();
    if (text === '') return;
    const created = await goalActions.createMilestone(goal.id, { title: text });
    if (created) setTitle('');
  };

  const done = milestones.filter((m) => m.status === 'done').length;

  return (
    <div>
      <p className="mb-3 text-[13px] text-text-muted">
        {milestones.length === 0
          ? t('milestones.empty')
          : t('milestones.summary', { done, total: milestones.length })}
      </p>

      {milestones.length > 0 ? (
        <ul
          ref={containerRef}
          aria-label={t('milestones.list')}
          data-sort-container=""
          className="mb-3"
        >
          {milestones.map((milestone) => (
            <MilestoneRow
              key={milestone.id}
              milestone={milestone}
              goal={goal}
              today={today}
              taskStats={snapshot?.milestoneTasks.get(milestone.id)}
              dragging={drag?.id === milestone.id}
              dropBefore={
                drag !== null && drag.id !== milestone.id && drag.dropBeforeId === milestone.id
              }
              offsetY={drag?.id === milestone.id ? drag.offsetY : 0}
              onGripPointerDown={onGripPointerDown}
              onGripPointerMove={onGripPointerMove}
              onGripPointerEnd={onGripPointerEnd}
              onEdit={() => {
                setEditing(milestone);
              }}
            />
          ))}
        </ul>
      ) : null}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <TextInput
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          aria-label={t('milestones.add')}
          placeholder={t('milestones.add_placeholder')}
          maxLength={200}
          className="h-9 w-full"
        />
      </form>

      <MilestoneDialog
        milestone={editing}
        goal={goal}
        today={today}
        onClose={() => {
          setEditing(null);
        }}
      />
    </div>
  );
}

interface MilestoneRowProps {
  milestone: Milestone;
  goal: Goal;
  today: LogicalDate;
  taskStats: Parameters<typeof milestoneTaskProgress>[0];
  dragging: boolean;
  dropBefore: boolean;
  offsetY: number;
  onGripPointerDown: ReturnType<typeof useRowDrag>['onGripPointerDown'];
  onGripPointerMove: ReturnType<typeof useRowDrag>['onGripPointerMove'];
  onGripPointerEnd: ReturnType<typeof useRowDrag>['onGripPointerEnd'];
  onEdit: () => void;
}

function MilestoneRow({
  milestone,
  goal,
  today,
  taskStats,
  dragging,
  dropBefore,
  offsetY,
  onGripPointerDown,
  onGripPointerMove,
  onGripPointerEnd,
  onEdit,
}: MilestoneRowProps): ReactElement {
  const { t } = useTranslation('goals');
  const f = useFormatters();
  const milestoneBase = useSetting('xp.milestone_base');
  const checkboxRef = useRef<HTMLButtonElement>(null);
  const done = milestone.status === 'done';
  const tasks = milestoneTaskProgress(taskStats);
  const overdue = !done && milestone.dueDate !== null && milestone.dueDate < today;
  const xp = milestoneXp(goal.size, milestone.xpReward, milestoneBase);

  return (
    <li
      data-sortable-row=""
      data-sort-id={milestone.id}
      style={dragging ? { transform: `translateY(${String(offsetY)}px)` } : undefined}
      className={cn(
        'group relative flex min-h-10 items-center gap-2.5 rounded-md px-2 py-1',
        'transition-colors duration-(--motion-fast) ease-app hover:bg-bg-hover/60',
        dragging && 'z-10 bg-bg-elevated shadow-md',
        dropBefore &&
          'before:absolute before:inset-x-2 before:-top-px before:h-0.5 before:rounded-full before:bg-accent',
      )}
    >
      <span
        aria-label={t('milestones.drag')}
        title={t('milestones.drag')}
        onPointerDown={(event) => {
          onGripPointerDown(event, milestone.id);
        }}
        onPointerMove={onGripPointerMove}
        onPointerUp={onGripPointerEnd}
        onPointerCancel={onGripPointerEnd}
        className="-ml-1 flex w-4 shrink-0 cursor-grab touch-none justify-center text-text-faint opacity-0 group-hover:opacity-100 active:cursor-grabbing"
      >
        <GripVertical size={14} strokeWidth={1.75} aria-hidden="true" />
      </span>

      <Checkbox
        ref={checkboxRef}
        checked={done}
        label={t(done ? 'milestones.reopen' : 'milestones.complete', { title: milestone.title })}
        onCheckedChange={() => {
          if (!done) rememberXpOrigin(milestone.id, checkboxRef.current);
          void goalActions.toggleMilestone(milestone.id);
        }}
      />

      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onEdit}
          className={cn(
            'block w-full truncate text-left text-[14px]',
            done ? 'text-text-faint line-through decoration-text-faint/60' : 'text-text',
          )}
        >
          {milestone.title}
        </button>
      </div>

      {milestone.dueDate ? (
        <Chip
          tone={overdue ? 'danger' : 'neutral'}
          title={t('milestones.due', { date: f.longDate(milestone.dueDate) })}
        >
          {f.relativeDay(milestone.dueDate, today)}
        </Chip>
      ) : null}
      {tasks.total > 0 ? (
        <Chip
          icon={<ListChecks size={11} strokeWidth={1.75} />}
          title={t('milestones.tasks', { done: tasks.done, total: tasks.total })}
        >
          {tasks.done}/{tasks.total}
        </Chip>
      ) : null}
      <Chip tone={done ? 'success' : 'neutral'} title={t('milestones.reward')}>
        +{xp} XP
      </Chip>

      <IconButton
        size="sm"
        label={t('milestones.edit')}
        onClick={onEdit}
        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        icon={<Pencil size={13} strokeWidth={1.75} />}
      />
      <IconButton
        size="sm"
        variant="danger"
        label={t('milestones.delete')}
        onClick={() => {
          void goalActions.removeMilestone(milestone.id);
        }}
        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        icon={<Trash2 size={13} strokeWidth={1.75} />}
      />
    </li>
  );
}
