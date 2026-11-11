import { useCallback, type KeyboardEvent, type RefObject } from 'react';
import { DIFFICULTIES, type Task } from '@/domain/tasks/types';
import { rememberXpOrigin } from '../../gamification/xpOrigin';
import { matchesAction } from '@/services/hotkeys';
import { focusActions } from '../../focus/actions';
import { taskActions } from '../actions';
import { useTasksUi } from '../store';
import { useDeleteTask } from './useDeleteTask';

export interface ListRow {
  task: Task;
  depth: 0 | 1;
  hasChildren: boolean;
}

interface Options {
  container: RefObject<HTMLElement | null>;
  rows: readonly ListRow[];
  sortable: boolean;
}

const rowElements = (container: HTMLElement | null): HTMLElement[] => [
  ...(container?.querySelectorAll<HTMLElement>('[data-task-row]') ?? []),
];

/**
 * The keyboard model of a task list (docs/features/today-and-tasks.md "Task row"):
 * ↑/↓ move, Space toggles, Enter opens details, E renames, D / T set date / time, 1–5 set the
 * difficulty, Del deletes, Ctrl+↑/↓ reorders, Tab / Shift+Tab indent / outdent, F starts or stops
 * a focus session on the task (rebindable).
 *
 * Letters are matched by physical key (`event.code`) so they work on the Russian layout too.
 * Only keys pressed on the row itself are handled; typing inside a row's inputs is untouched.
 */
export function useTaskListKeys({ container, rows, sortable }: Options) {
  const requestDelete = useDeleteTask();

  return useCallback(
    (event: KeyboardEvent<HTMLElement>, task: Task): void => {
      if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
      const ui = useTasksUi.getState();
      const index = rows.findIndex((row) => row.task.id === task.id);
      const row = rows[index];
      if (!row) return;
      const modifier = event.ctrlKey || event.metaKey;
      const handled = (): void => {
        event.preventDefault();
        event.stopPropagation();
      };

      // Navigation and reordering by arrows.
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        handled();
        if (modifier) {
          if (!sortable || row.depth !== 0) return;
          const top = rows.filter((r) => r.depth === 0);
          const position = top.findIndex((r) => r.task.id === task.id);
          const target = position + step;
          if (target < 0 || target >= top.length) return;
          void taskActions.reorder(
            top.map((r) => ({ id: r.task.id, sortOrder: r.task.sortOrder })),
            task.id,
            target,
          );
        } else {
          rowElements(container.current)[index + step]?.focus();
        }
        return;
      }

      // F (rebindable): focus on this task, or stop its running session.
      if (!modifier && matchesAction('focus.toggle', event)) {
        handled();
        void focusActions.toggleForTask(task.id);
        return;
      }

      if (event.key === 'Tab' && sortable) {
        if (!event.shiftKey && row.depth === 0 && !row.hasChildren) {
          const above = rows.slice(0, index).findLast((r) => r.depth === 0);
          if (above) {
            handled();
            void taskActions.setParent(task.id, above.task.id);
          }
        } else if (event.shiftKey && row.depth === 1) {
          handled();
          void taskActions.setParent(task.id, null);
        }
        return;
      }

      if (modifier || event.altKey) return;

      if (event.key === ' ') {
        handled();
        if (task.status !== 'done') {
          rememberXpOrigin(task.id, event.currentTarget.querySelector('[role="checkbox"]'));
        }
        void taskActions.toggle(task.id);
      } else if (event.key === 'Enter') {
        handled();
        ui.openDetail(task.id);
      } else if (event.key === 'Delete') {
        handled();
        requestDelete(task);
      } else if (event.code === 'KeyE') {
        handled();
        ui.startEdit(task.id, 'title');
      } else if (event.code === 'KeyD' && task.status !== 'done') {
        handled();
        ui.startEdit(task.id, 'date');
      } else if (event.code === 'KeyT' && task.status !== 'done') {
        handled();
        ui.startEdit(task.id, 'time');
      } else {
        const digit = /^(?:Digit|Numpad)([1-5])$/.exec(event.code);
        const difficulty = digit ? DIFFICULTIES[Number(digit[1]) - 1] : undefined;
        if (difficulty) {
          handled();
          void taskActions.update(task.id, { difficulty });
        }
      }
    },
    [container, requestDelete, rows, sortable],
  );
}
