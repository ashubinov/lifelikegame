import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getRepos } from '@/db/instance';
import { systemTimeZone } from '@/services/clock';
import { PROGRESS_ROOT } from '@/services/queryInvalidation';
import { useSetting } from '../settings/hooks';
import { useSettingsStore } from '../settings/store';
import { useToday } from '../tasks/useToday';
import { loadStats, type StatsData } from './load';

/**
 * The Stats page's data. The key lives under the progress root, so every XP, task, habit, goal
 * and achievement event that changes the numbers makes it stale (see `queryInvalidation`).
 */
export function useStats(): { data: StatsData | undefined; isError: boolean; error: unknown } {
  const today = useToday();
  const range = useSetting('stats.range');
  const compare = useSetting('stats.compare');
  const dayStart = useSetting('general.day_start_hour');
  const weekStart = useSetting('general.week_start');
  const curve = useSetting('xp.level_curve');
  const minActions = useSetting('streak.min_actions');
  const partial = useSetting('habits.partial_keeps_streak');
  const skillCurve = useSetting('xp.skill_curve');
  const query = useQuery({
    queryKey: [
      PROGRESS_ROOT,
      'stats',
      today,
      range,
      compare,
      dayStart,
      weekStart,
      curve,
      minActions,
      partial,
      skillCurve,
    ],
    queryFn: () =>
      loadStats(getRepos(), {
        settings: useSettingsStore.getState().settings,
        today,
        timeZone: systemTimeZone(),
      }),
    placeholderData: keepPreviousData,
  });
  return { data: query.data, isError: query.isError, error: query.error };
}
