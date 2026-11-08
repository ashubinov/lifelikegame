import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { getRepos } from '@/db/instance';
import { bus } from '@/services/bus';
import { logger } from '@/services/logger';
import { undoStack } from '@/services/undoStack';
import { toast } from '@/ui/toast/toastStore';
import { useSetting } from '../settings/hooks';
import { goalActions } from './actions';
import { useCompletionStore } from './completionStore';

/**
 * Turns bus events into the small UI reactions of the goal flow (docs/01-architecture.md §2): the
 * "goal completed" overlay (or a toast when celebrations are off), the "goal deleted — Undo"
 * toast, and the gentle "this goal is at 100% — complete it?" suggestion. Renders nothing; mount
 * once in the shell.
 */
export function GoalEffects(): null {
  const { t } = useTranslation('goals');
  const celebration = useSetting('appearance.celebration');
  const suggest = useSetting('goals.suggest_completion');

  useEffect(() => {
    // The delete toast must only ever undo *that* deletion.
    let deleteToast: { id: string; version: number } | null = null;
    const stopWatching = undoStack.subscribe(() => {
      if (deleteToast && undoStack.getVersion() !== deleteToast.version) {
        toast.dismiss(deleteToast.id);
        deleteToast = null;
      }
    });

    const suggestCompletion = (goalId: string | null): void => {
      if (!suggest || goalId === null) return;
      void goalActions.readyToComplete(goalId).then((goal) => {
        if (!goal) return;
        toast.show({
          title: t('suggest.ready', { title: goal.title }),
          duration: 8000,
          action: {
            label: t('suggest.complete'),
            onClick: () => {
              void goalActions.complete(goal.id);
            },
          },
        });
      });
    };

    const offs = [
      bus.on('goal.completed', (event) => {
        void getRepos()
          .goals.get(event.goalId)
          .then((goal) => {
            const title = goal?.title ?? '';
            if (celebration === 'off') {
              toast.show({
                title: t('completed.toast', { title, xp: event.xp }),
                duration: 5000,
              });
            } else {
              useCompletionStore.getState().push({
                goalId: event.goalId,
                title,
                daysTaken: event.daysTaken,
                tasksDone: event.tasksDone,
                xp: event.xp,
              });
            }
          })
          .catch((error: unknown) => {
            logger.error('failed to announce a completed goal', error);
          });
      }),

      bus.on('undo.pushed', (event) => {
        if (event.kind !== 'goal_deleted') return;
        const id = toast.show({
          title: t('undo.deleted', { title: String(event.params.title ?? '') }),
          duration: 6000,
          action: {
            label: t('undo.button'),
            onClick: () => {
              void undoStack.undo();
            },
          },
        });
        deleteToast = { id, version: undoStack.getVersion() };
      }),

      bus.on('task.completed', (event) => {
        // Only top-level tasks count towards a goal.
        if (event.parentTaskId !== null) return;
        void getRepos()
          .tasks.get(event.taskId)
          .then((task) => {
            suggestCompletion(task?.goalId ?? null);
          })
          .catch((error: unknown) => {
            logger.error('failed to check the goal of a finished task', error);
          });
      }),

      bus.on('milestone.completed', (event) => {
        suggestCompletion(event.goalId);
      }),
    ];

    return () => {
      stopWatching();
      for (const off of offs) off();
    };
  }, [celebration, suggest, t]);

  return null;
}
