import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { getRepos } from '@/db/instance';
import { bus } from '@/services/bus';
import { logger } from '@/services/logger';
import { undoStack } from '@/services/undoStack';
import { toast } from '@/ui/toast/toastStore';
import { useSetting } from '../settings/hooks';
import { taskActions } from '../tasks/actions';
import { useSkillsUi } from './store';

interface Batch {
  levelUps: Map<string, number>;
  mastered: Set<string>;
  unlocked: Set<string>;
}

const emptyBatch = (): Batch => ({
  levelUps: new Map(),
  mastered: new Set(),
  unlocked: new Set(),
});

/**
 * Turns bus events into the small UI reactions of the skill flow: a node that levelled up pulses
 * once, and a calm toast says which skills grew, were mastered or opened. Events from one action
 * (finishing a task can move several skills) are gathered into one toast per kind. Also offers
 * "Undo" after a skill or tree is deleted. Renders nothing; mount once in the shell.
 */
export function SkillEffects(): null {
  const { t } = useTranslation('skills');
  const celebration = useSetting('appearance.celebration');

  useEffect(() => {
    let batch = emptyBatch();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let deleteToast: { id: string; version: number } | null = null;

    const stopWatching = undoStack.subscribe(() => {
      if (deleteToast && undoStack.getVersion() !== deleteToast.version) {
        toast.dismiss(deleteToast.id);
        deleteToast = null;
      }
    });

    const nameOf = async (skillId: string): Promise<string> =>
      (await getRepos().skills.getSkill(skillId))?.name ?? '';

    const namesOf = async (ids: Iterable<string>): Promise<string[]> =>
      (await Promise.all([...ids].map(nameOf))).filter((name) => name !== '');

    const flush = async (): Promise<void> => {
      const { levelUps, mastered, unlocked } = batch;
      batch = emptyBatch();
      timer = undefined;
      if (celebration === 'off') return;
      try {
        if (levelUps.size > 0) {
          const entries = await Promise.all(
            [...levelUps].map(async ([id, level]) => ({ name: await nameOf(id), level })),
          );
          const named = entries.filter((entry) => entry.name !== '');
          const first = named[0];
          if (named.length === 1 && first) {
            toast.show({
              title: t('effects.level_up_single', { name: first.name, level: first.level }),
              duration: 4000,
            });
          } else if (named.length > 1) {
            toast.show({
              title: t('effects.level_up_multi', {
                list: named.map((entry) => `${entry.name} · ${String(entry.level)}`).join(', '),
              }),
              duration: 4500,
            });
          }
        }
        if (mastered.size > 0) {
          const names = await namesOf(mastered);
          if (names.length > 0) {
            toast.show({
              kind: 'success',
              title: t(names.length === 1 ? 'effects.mastered_single' : 'effects.mastered_multi', {
                name: names[0],
                list: names.join(', '),
              }),
              duration: 6000,
            });
          }
        }
        if (unlocked.size > 0) {
          const names = await namesOf(unlocked);
          if (names.length > 0) {
            toast.show({
              title: t(names.length === 1 ? 'effects.unlocked_single' : 'effects.unlocked_multi', {
                name: names[0],
                list: names.join(', '),
              }),
              duration: 5000,
            });
          }
        }
      } catch (error) {
        logger.warn('skill toast failed', { reason: String(error) });
      }
    };

    const schedule = (): void => {
      timer ??= setTimeout(() => {
        void flush();
      }, 60);
    };

    const offs = [
      bus.on('skill.level_up', (event) => {
        useSkillsUi.getState().pulse(event.skillId);
        batch.levelUps.set(event.skillId, event.to);
        schedule();
      }),
      bus.on('skill.mastered', (event) => {
        batch.mastered.add(event.skillId);
        schedule();
      }),
      bus.on('skill.unlocked', (event) => {
        useSkillsUi.getState().pulse(event.skillId);
        batch.unlocked.add(event.skillId);
        schedule();
      }),
      bus.on('undo.pushed', (event) => {
        if (event.kind !== 'skill_deleted' && event.kind !== 'skill_tree_deleted') return;
        const id = toast.show({
          title: t(
            event.kind === 'skill_deleted' ? 'effects.skill_deleted' : 'effects.tree_deleted',
            {
              title: String(event.params.title ?? ''),
            },
          ),
          duration: 6000,
          action: {
            label: t('effects.undo'),
            onClick: () => {
              void taskActions.undo();
            },
          },
        });
        deleteToast = { id, version: undoStack.getVersion() };
      }),
    ];

    return () => {
      for (const off of offs) off();
      stopWatching();
      if (timer) clearTimeout(timer);
    };
  }, [t, celebration]);

  return null;
}
