import { useQuery } from '@tanstack/react-query';
import { getRepos } from '@/db/instance';
import { PROGRESS_ROOT } from '@/services/queryInvalidation';
import { useSetting } from '../settings/hooks';
import { useSettingsStore } from '../settings/store';
import { useToday } from '../tasks/useToday';
import { loadProgress, type Progress } from './progress';

/**
 * The profile's progress (total XP, level, today's XP, global streak). Re-read whenever the
 * ledger or the tasks change (see `queryInvalidation`) and when a rule that affects it is edited.
 */
export function useProgress(): Progress | undefined {
  const today = useToday();
  const curve = useSetting('xp.level_curve');
  const allowDelevel = useSetting('gamification.allow_delevel');
  const minActions = useSetting('streak.min_actions');
  return useQuery({
    queryKey: [PROGRESS_ROOT, 'summary', today, curve, allowDelevel, minActions],
    queryFn: () => loadProgress(getRepos(), useSettingsStore.getState().settings, today),
  }).data;
}
