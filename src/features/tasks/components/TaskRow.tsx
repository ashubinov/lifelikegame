import { ChevronRight, GripVertical } from 'lucide-react';
import {
  memo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import { useTranslation } from 'react-i18next';
import { needsBreakdownHint, type Task } from '@/domain/tasks/types';
import { aiEntries } from '../../ai/entries';
import type { LogicalDate } from '@/domain/time';
import { cn } from '@/lib/cn';
import { Checkbox } from '@/ui/Checkbox';
import { rememberXpOrigin } from '../../gamification/xpOrigin';
import { taskActions } from '../actions';
import { useTasksUi } from '../store';
import { RowMenu } from './RowMenu';
import { DateField, TimeField } from './TaskFields';
import { SubtaskMark, TaskChips } from './TaskChips';
import { useDeleteTask } from './useDeleteTask';

export interface RowDragProps {
  dragging: boolean;
  /** Draw the drop indicator above this row. */
  dropBefore: boolean;
  offsetY: number;
  onGripPointerDown: (event: PointerEvent<HTMLElement>, id: string) => void;
  onGripPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onGripPointerEnd: (event: PointerEvent<HTMLElement>) => void;
}

export interface TaskRowProps {
  task: Task;
  childTasks?: readonly Task[];
  depth: 0 | 1;
  today: LogicalDate;
  /** Show the planned date chip. */
  showDate: boolean;
  /** Show the goal chip (default). */
  showGoal?: boolean;
  /** Real XP earned (finished tasks). */
  xp?: number;
  /** Roving tab stop: exactly one row of a list is reachable with Tab. */
  tabbable: boolean;
  selected: boolean;
  /** Present for rows that can be dragged to reorder. */
  drag?: RowDragProps;
  /** Subtask toggle state; `undefined` when the task has no subtasks. */
  expanded?: boolean;
  onKeyDown: (event: KeyboardEvent<HTMLElement>, task: Task) => void;
}

/** One task: checkbox, title (double-click to rename), chips and hover actions. */
export const TaskRow = memo(function TaskRow({
  task,
  childTasks = [],
  depth,
  today,
  showDate,
  showGoal = true,
  xp,
  tabbable,
  selected,
  drag,
  expanded,
  onKeyDown,
}: TaskRowProps): ReactElement {
  const { t } = useTranslation('tasks');
  const editing = useTasksUi((state) =>
    state.editing?.id === task.id ? state.editing.field : null,
  );
  const startEdit = useTasksUi((state) => state.startEdit);
  const stopEdit = useTasksUi((state) => state.stopEdit);
  const select = useTasksUi((state) => state.select);
  const openDetail = useTasksUi((state) => state.openDetail);
  const toggleCollapsed = useTasksUi((state) => state.toggleCollapsed);
  const requestDelete = useDeleteTask();

  const checkboxRef = useRef<HTMLButtonElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const done = task.status === 'done';
  const cancelled = task.status === 'cancelled';
  const [draft, setDraft] = useState(task.title);

  const toggle = (): void => {
    if (task.status !== 'done') rememberXpOrigin(task.id, checkboxRef.current);
    void taskActions.toggle(task.id);
  };

  const commitTitle = (): void => {
    const title = draft.trim();
    stopEdit();
    if (title && title !== task.title) void taskActions.update(task.id, { title });
    else setDraft(task.title);
  };

  return (
    <div
      ref={rowRef}
      role="listitem"
      data-task-row=""
      data-task-id={task.id}
      data-sortable-row={drag ? '' : undefined}
      tabIndex={tabbable ? 0 : -1}
      aria-current={selected ? 'true' : undefined}
      onFocus={(event) => {
        if (event.target === event.currentTarget) select(task.id);
      }}
      onKeyDown={(event) => {
        onKeyDown(event, task);
      }}
      style={drag?.dragging ? { transform: `translateY(${String(drag.offsetY)}px)` } : undefined}
      className={cn(
        'group relative rounded-md outline-none',
        'transition-colors duration-(--motion-fast) ease-app',
        selected ? 'bg-bg-hover' : 'hover:bg-bg-hover/60',
        'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
        drag?.dragging && 'z-10 bg-bg-elevated shadow-md',
        drag?.dropBefore &&
          'before:absolute before:inset-x-2 before:-top-px before:h-0.5 before:rounded-full before:bg-accent',
      )}
    >
      <div className={cn('flex min-h-9 items-center gap-2.5 px-2 py-1', depth === 1 && 'pl-9')}>
        {drag ? (
          <span
            aria-label={t('row.drag')}
            title={t('row.drag')}
            onPointerDown={(event) => {
              drag.onGripPointerDown(event, task.id);
            }}
            onPointerMove={drag.onGripPointerMove}
            onPointerUp={drag.onGripPointerEnd}
            onPointerCancel={drag.onGripPointerEnd}
            className="-ml-1 flex w-4 shrink-0 cursor-grab touch-none justify-center text-text-faint opacity-0 group-hover:opacity-100 active:cursor-grabbing"
          >
            <GripVertical size={14} strokeWidth={1.75} aria-hidden="true" />
          </span>
        ) : depth === 0 ? (
          <span className="-ml-1 w-4 shrink-0" aria-hidden="true" />
        ) : null}
        {depth === 1 ? <SubtaskMark /> : null}

        <Checkbox
          ref={checkboxRef}
          checked={done}
          onCheckedChange={toggle}
          size={depth === 1 ? 'sm' : 'md'}
          label={t(done ? 'row.reopen' : cancelled ? 'row.reopen_cancelled' : 'row.complete')}
        />

        <div className="min-w-0 flex-1">
          {editing === 'title' ? (
            <input
              autoFocus
              value={draft}
              aria-label={t('detail.title_label')}
              onChange={(event) => {
                setDraft(event.target.value);
              }}
              onBlur={commitTitle}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Enter') commitTitle();
                if (event.key === 'Escape') {
                  setDraft(task.title);
                  stopEdit();
                }
              }}
              className="h-7 w-full rounded-md border border-accent bg-bg-sunken px-2 text-[14px] text-text outline-none"
            />
          ) : (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                // Keep the keyboard model working after a mouse click: focus the row itself.
                rowRef.current?.focus();
                select(task.id);
                if (useTasksUi.getState().detailId !== null) openDetail(task.id);
              }}
              onDoubleClick={() => {
                setDraft(task.title);
                startEdit(task.id, 'title');
              }}
              className={cn(
                'block w-full truncate text-left text-[14px] transition-colors duration-(--motion-base)',
                done || cancelled ? 'text-text-faint' : 'text-text',
                done && 'line-through decoration-text-faint/60',
              )}
            >
              {task.title}
            </button>
          )}
        </div>

        {editing === 'date' ? (
          <div
            className="w-44 shrink-0"
            onKeyDown={(event) => {
              event.stopPropagation();
            }}
          >
            <DateField
              autoFocus
              picker={false}
              label={t('row.set_date')}
              placeholder={t('row.date_placeholder')}
              today={today}
              value={task.scheduledDate}
              onChange={(date) => {
                void taskActions.update(task.id, { scheduledDate: date });
              }}
              onDone={stopEdit}
            />
          </div>
        ) : null}
        {editing === 'time' ? (
          <div
            className="w-36 shrink-0"
            onKeyDown={(event) => {
              event.stopPropagation();
            }}
          >
            <TimeField
              autoFocus
              label={t('row.set_time')}
              placeholder={t('row.time_placeholder')}
              value={task.scheduledTime}
              onChange={(time) => {
                void taskActions.update(task.id, { scheduledTime: time });
              }}
              onDone={stopEdit}
            />
          </div>
        ) : null}

        {expanded !== undefined ? (
          <button
            type="button"
            tabIndex={-1}
            aria-expanded={expanded}
            aria-label={t(expanded ? 'row.collapse' : 'row.expand')}
            onClick={() => {
              toggleCollapsed(task.id);
            }}
            className="rounded-sm p-0.5 text-text-faint hover:text-text"
          >
            <ChevronRight
              size={14}
              strokeWidth={1.75}
              className={cn(
                'transition-transform duration-(--motion-fast)',
                expanded && 'rotate-90',
              )}
            />
          </button>
        ) : null}

        <TaskChips
          task={task}
          childTasks={childTasks}
          today={today}
          showDate={showDate}
          showGoal={showGoal}
          xp={xp}
        />

        <RowMenu
          task={task}
          onOpenDetails={() => {
            openDetail(task.id);
          }}
          onEdit={(field) => {
            if (field === 'title') setDraft(task.title);
            startEdit(task.id, field);
          }}
          onStatus={(status) => {
            void taskActions.setStatus(task.id, status);
          }}
          onDelete={() => {
            requestDelete(task);
          }}
        />
      </div>

      {needsBreakdownHint(task) ? (
        <div
          className={cn(
            'flex flex-wrap items-center gap-x-3 gap-y-1 pr-3 pb-1.5 pl-[52px] text-[12px] text-text-muted',
            depth === 1 && 'pl-16',
          )}
        >
          <span>{t('row.rollover_hint', { count: task.rolloverCount })}</span>
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              openDetail(task.id);
            }}
            className="text-accent hover:underline"
          >
            {t('row.hint_add_subtasks')}
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              void aiEntries.breakDown(task);
            }}
            className="text-accent hover:underline"
          >
            {t('row.hint_ai_break_down')}
          </button>
          {task.scheduledDate ? (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                void taskActions.update(task.id, { scheduledDate: null });
              }}
              className="text-accent hover:underline"
            >
              {t('row.hint_remove_date')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});
