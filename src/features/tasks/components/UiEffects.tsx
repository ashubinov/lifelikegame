import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { bus } from '@/services/bus';
import { undoStack } from '@/services/undoStack';
import { toast } from '@/ui/toast/toastStore';
import { useLevelUpStore } from '../../gamification/levelUpStore';
import { useSetting } from '../../settings/hooks';
import { taskActions } from '../actions';
import { useTasksUi } from '../store';

/**
 * Turns bus events into the small UI reactions of the task flow (docs/01-architecture.md §2):
 * the "task deleted — Undo" toast, "undone/redone" notes, the "all subtasks done — finish the
 * task?" suggestion, the level-up overlay, and closing the detail sheet of a deleted task.
 * Renders nothing; mount once in the shell.
 */
export function UiEffects(): null {
  const { t } = useTranslation(['tasks', 'gamification']);
  const celebration = useSetting('appearance.celebration');
  const confirmDelete = useSetting('tasks.confirm_delete');

  useEffect(() => {
    // The delete toast must only ever undo *that* deletion: it disappears as soon as the undo
    // history changes in any other way.
    let deleteToast: { id: string; version: number } | null = null;
    const stopWatching = undoStack.subscribe(() => {
      if (deleteToast && undoStack.getVersion() !== deleteToast.version) {
        toast.dismiss(deleteToast.id);
        deleteToast = null;
      }
    });

    const offs = [
      bus.on('undo.pushed', (event) => {
        if (event.kind !== 'task_deleted' || confirmDelete) return;
        const id = toast.show({
          title: t('tasks:undo.deleted', { title: String(event.params.title ?? '') }),
          duration: 6000,
          action: {
            label: t('tasks:undo.button'),
            onClick: () => {
              void taskActions.undo();
            },
          },
        });
        deleteToast = { id, version: undoStack.getVersion() };
      }),

      bus.on('undo.performed', (event) => {
        toast.show({
          title: t(event.direction === 'undo' ? 'tasks:undo.undone' : 'tasks:undo.redone', {
            what: t(`tasks:undo.kind_${event.kind}`),
          }),
          duration: 2500,
        });
      }),

      bus.on('task.completed', (event) => {
        const parentId = event.parentTaskId;
        if (!event.allSubtasksDone || parentId === null) return;
        toast.show({
          title: t('tasks:undo.all_subtasks_done'),
          duration: 7000,
          action: {
            label: t('tasks:undo.finish_parent'),
            onClick: () => {
              void taskActions.complete(parentId);
            },
          },
        });
      }),

      // The end-of-day summary of penalties (hard / custom mode), e.g. "Штрафы: −35 XP (2 …)".
      bus.on('day.closed', (event) => {
        const p = event.summary.penalties;
        if (!p || (event.summary.penaltyXp <= 0 && p.decayXp <= 0)) return;
        const parts: string[] = [];
        if (p.overdueTasks > 0) {
          parts.push(t('gamification:penalty.overdue_tasks', { count: p.overdueTasks }));
        }
        if (p.missedHabits > 0) {
          parts.push(t('gamification:penalty.missed_habits', { count: p.missedHabits }));
        }
        if (p.decayedSkills > 0) {
          parts.push(t('gamification:penalty.decayed_skills', { count: p.decayedSkills }));
        }
        toast.show({
          title: t('gamification:penalty.toast', { xp: event.summary.penaltyXp }),
          description: parts.join(', '),
          duration: 8000,
        });
      }),

      bus.on('task.deleted', (event) => {
        if (useTasksUi.getState().detailId === event.taskId) useTasksUi.getState().openDetail(null);
      }),

      bus.on('level.up', (event) => {
        if (celebration === 'off') {
          toast.show({
            title: t('gamification:level_up.toast', { level: event.to }),
            duration: 4000,
          });
        } else {
          useLevelUpStore.getState().push({
            from: event.from,
            to: event.to,
            cosmeticIds: event.cosmeticIds,
          });
        }
      }),
    ];

    return () => {
      stopWatching();
      for (const off of offs) off();
    };
  }, [celebration, confirmDelete, t]);

  return null;
}
