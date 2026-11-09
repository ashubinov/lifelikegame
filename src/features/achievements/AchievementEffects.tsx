import { useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { getRepos } from '@/db/instance';
import { bus } from '@/services/bus';
import { logger } from '@/services/logger';
import { toast } from '@/ui/toast/toastStore';
import { useSetting } from '../settings/hooks';
import { RarityIcon } from './components/RarityIcon';
import { useAchievementText } from './hooks';

/** Unlocks that arrive within this window are shown as one toast. */
export const UNLOCK_BATCH_MS = 500;

/**
 * The unlock toast (design system §7): the icon in a rarity ring, the title and "+XP". Several
 * unlocks at once — for example the start-up pass catching up on old rules — become one grouped
 * toast ("Получено 3 достижения"). Subscribes to the bus; renders nothing. Mount once in the shell.
 */
export function AchievementEffects(): null {
  const { t } = useTranslation('achievements');
  const text = useAchievementText();
  const celebration = useSetting('appearance.celebration');
  const navigate = useNavigate();

  useEffect(() => {
    let batch: { id: string; xp: number }[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    const open = (): void => {
      void navigate({ to: '/achievements' });
    };

    const flush = async (): Promise<void> => {
      const unlocks = batch;
      batch = [];
      timer = undefined;
      if (unlocks.length === 0 || celebration === 'off') return;
      try {
        if (unlocks.length > 1) {
          toast.show({
            title: t('toast.grouped', { count: unlocks.length }),
            description: t('toast.grouped_description'),
            duration: 6000,
            action: { label: t('toast.open'), onClick: open },
          });
          return;
        }
        const only = unlocks[0];
        if (!only) return;
        const achievement = await getRepos().achievements.get(only.id);
        if (!achievement) return;
        toast.show({
          title: t('toast.single'),
          description: t('toast.single_description', {
            title: text.title(achievement),
            xp: only.xp,
          }),
          icon: <RarityIcon icon={achievement.icon} rarity={achievement.rarity} size={36} />,
          duration: 6000,
          action: { label: t('toast.open'), onClick: open },
        });
      } catch (error) {
        logger.warn('achievement toast failed', error);
      }
    };

    const off = bus.on('achievement.unlocked', (event) => {
      batch.push({ id: event.achievementId, xp: event.xp });
      timer ??= setTimeout(() => {
        void flush();
      }, UNLOCK_BATCH_MS);
    });

    return () => {
      off();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [celebration, navigate, t, text]);

  return null;
}
