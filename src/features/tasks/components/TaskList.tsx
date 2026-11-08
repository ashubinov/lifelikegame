import { useCallback, useLayoutEffect, useMemo, useRef, type ReactElement } from 'react';
import type { TaskNode } from '@/domain/tasks/types';
import type { LogicalDate } from '@/domain/time';
import { taskActions } from '../actions';
import { useTasksUi } from '../store';
import { useRowDrag } from '@/lib/useRowDrag';
import { TaskRow, type RowDragProps } from './TaskRow';
import { useTaskListKeys, type ListRow } from './useTaskListKeys';

interface TaskListProps {
  tasks: readonly TaskNode[];
  today: LogicalDate;
  /** Show each task's planned date. */
  showDate: boolean;
  /** Show each task's goal chip (default). */
  showGoal?: boolean;
  /** Allow drag / Ctrl+arrow reordering and Tab indenting. */
  sortable: boolean;
  /** Real XP per task id (finished tasks). */
  xpById?: ReadonlyMap<string, number>;
  'aria-label': string;
}

/**
 * A list of top-level tasks with their subtasks as indented rows. Owns the roving focus, the
 * keyboard model and drag-to-reorder; rows stay dumb.
 */
export function TaskList({
  tasks,
  today,
  showDate,
  showGoal = true,
  sortable,
  xpById,
  'aria-label': ariaLabel,
}: TaskListProps): ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const selectedId = useTasksUi((state) => state.selectedId);
  const collapsed = useTasksUi((state) => state.collapsed);

  const rows = useMemo<
    (ListRow & { expanded?: boolean; children: readonly TaskNode['children'][number][] })[]
  >(
    () =>
      tasks.flatMap((node) => {
        const isExpanded = !collapsed.has(node.id);
        const parent = {
          task: node,
          depth: 0 as const,
          hasChildren: node.children.length > 0,
          expanded: node.children.length > 0 ? isExpanded : undefined,
          children: node.children,
        };
        const subtasks = isExpanded
          ? node.children.map((child) => ({
              task: child,
              depth: 1 as const,
              hasChildren: false,
              expanded: undefined,
              children: [],
            }))
          : [];
        return [parent, ...subtasks];
      }),
    [tasks, collapsed],
  );

  const onKeyDown = useTaskListKeys({ container: containerRef, rows, sortable });

  const onDrop = useCallback(
    (id: string, targetIndex: number) => {
      void taskActions.reorder(
        tasks.map((task) => ({ id: task.id, sortOrder: task.sortOrder })),
        id,
        targetIndex,
      );
    },
    [tasks],
  );
  const { drag, onGripPointerDown, onGripPointerMove, onGripPointerEnd } = useRowDrag(
    containerRef,
    onDrop,
  );

  // Keep a keyboard user's place: when the focused row disappears (finished, moved, deleted),
  // focus the row that now occupies its position instead of dropping to the page body.
  const lastIndex = useRef(0);
  const hadFocus = useRef(false);
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const elements = [...container.querySelectorAll<HTMLElement>('[data-task-row]')];
    if (container.contains(document.activeElement)) {
      hadFocus.current = true;
      const index = elements.findIndex((element) => element === document.activeElement);
      if (index >= 0) lastIndex.current = index;
    } else if (hadFocus.current && document.activeElement === document.body) {
      elements[Math.min(lastIndex.current, elements.length - 1)]?.focus();
    }
  });

  const tabbableId = rows.some((row) => row.task.id === selectedId)
    ? selectedId
    : (rows[0]?.task.id ?? null);

  const dragFor = (id: string): RowDragProps | undefined => {
    if (!sortable) return undefined;
    const active = drag?.id === id;
    return {
      dragging: active,
      dropBefore: drag !== null && drag.id !== id && drag.dropBeforeId === id,
      offsetY: active ? drag.offsetY : 0,
      onGripPointerDown,
      onGripPointerMove,
      onGripPointerEnd,
    };
  };

  return (
    <div
      ref={containerRef}
      role="list"
      aria-label={ariaLabel}
      onBlur={(event) => {
        // A blur from an element that is no longer in the list means the row was removed, not
        // that the user moved away: keep the flag so focus can be restored.
        const stillInside = event.currentTarget.contains(event.target);
        if (stillInside && !event.currentTarget.contains(event.relatedTarget)) {
          hadFocus.current = false;
        }
      }}
    >
      {rows.map((row) => (
        <TaskRow
          key={row.task.id}
          task={row.task}
          childTasks={row.children}
          depth={row.depth}
          today={today}
          showDate={showDate}
          showGoal={showGoal}
          xp={xpById?.get(row.task.id)}
          tabbable={row.task.id === tabbableId}
          selected={row.task.id === selectedId}
          drag={row.depth === 0 ? dragFor(row.task.id) : undefined}
          expanded={row.expanded}
          onKeyDown={onKeyDown}
        />
      ))}
    </div>
  );
}
