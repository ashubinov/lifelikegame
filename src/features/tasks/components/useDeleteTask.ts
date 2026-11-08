import { useCallback } from 'react';
import type { Task } from '@/domain/tasks/types';
import { useSetting } from '../../settings/hooks';
import { taskActions } from '../actions';
import { useTasksUi } from '../store';

/**
 * Returns the "delete this task" handler. With `tasks.confirm_delete` on it opens the
 * confirmation dialog; otherwise it deletes at once and the undo toast takes over.
 */
export function useDeleteTask(): (task: Pick<Task, 'id' | 'title'>) => void {
  const confirm = useSetting('tasks.confirm_delete');
  const askDelete = useTasksUi((state) => state.askDelete);
  return useCallback(
    (task) => {
      if (confirm) askDelete(task);
      else void taskActions.remove(task.id);
    },
    [confirm, askDelete],
  );
}
