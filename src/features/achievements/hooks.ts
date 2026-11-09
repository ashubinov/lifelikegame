import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { getRepos } from '@/db/instance';
import type { Achievement } from '@/domain/achievements/types';

export const achievementsQueryKey = ['achievements', 'list'] as const;

/** Every live achievement with its cached progress. */
export function useAchievements(): Achievement[] | undefined {
  return useQuery({
    queryKey: achievementsQueryKey,
    queryFn: () => getRepos().achievements.list(),
  }).data;
}

export interface AchievementText {
  title: (achievement: Pick<Achievement, 'title' | 'source'>) => string;
  description: (achievement: Pick<Achievement, 'description' | 'source'>) => string;
  /** The name of a built-in by its key (for cosmetic unlock hints). */
  titleOfKey: (key: string) => string;
  titleOfId: (id: string) => string;
}

/** Built-in achievements store i18n keys; user and AI ones store their own text. */
export function useAchievementText(): AchievementText {
  const { t } = useTranslation('achievements');
  return useMemo(() => {
    // The keys are data, not literals, so they cannot be checked at compile time.
    const translate = t as unknown as (key: string) => string;
    return {
      title: (a) => (a.source === 'builtin' ? translate(a.title) : a.title),
      description: (a) => (a.source === 'builtin' ? translate(a.description) : a.description),
      titleOfKey: (key) => translate(`ach.${key}.title`),
      titleOfId: (id) => (id.startsWith('ach_') ? translate(`ach.${id.slice(4)}.title`) : id),
    };
  }, [t]);
}
