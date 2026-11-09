import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { getRepos } from '@/db/instance';
import type { WidgetSettings } from '@/domain/dashboard/widgets';
import { skillLevelFromXp } from '@/domain/skills/levels';
import { dailyXp } from '@/domain/stats/xp';
import { addDays, type LogicalDate } from '@/domain/time';
import { PROGRESS_ROOT } from '@/services/queryInvalidation';
import { setSetting } from '../settings/actions';
import { reportFailure } from '../settings/components/reportFailure';
import { useSetting } from '../settings/hooks';
import { useSettingsStore } from '../settings/store';
import { useSkillsSnapshot } from '../skills/hooks';
import { useToday } from '../tasks/useToday';

export interface DayXp {
  date: LogicalDate;
  xp: number;
}

/** Profile XP for each of the last `days` days (oldest first), zero where nothing happened. */
export function useXpDays(days: number): DayXp[] | undefined {
  const today = useToday();
  return useQuery({
    queryKey: [PROGRESS_ROOT, 'xp-days', today, days],
    queryFn: async () => {
      const from = addDays(today, -(days - 1));
      const perDay = dailyXp(await getRepos().stats.xpByDayReason(from, today));
      return Array.from({ length: days }, (_, index) => {
        const date = addDays(from, index);
        return { date, xp: perDay.get(date) ?? 0 };
      });
    },
  }).data;
}

/** Finished tasks + done habit logs for each of the last 365 days (the activity heatmap). */
export function useActivityDays(): { cells: [LogicalDate, number][]; max: number } | undefined {
  const today = useToday();
  return useQuery({
    queryKey: [PROGRESS_ROOT, 'activity-days', today],
    queryFn: async () => {
      const repos = getRepos();
      const tasks = await repos.tasks.completedCountsByDate();
      const habits = await repos.habits.doneCountsByDate();
      const cells: [LogicalDate, number][] = [];
      let max = 0;
      for (let date = addDays(today, -364); date <= today; date = addDays(date, 1)) {
        const value = (tasks.get(date) ?? 0) + (habits.get(date) ?? 0);
        max = Math.max(max, value);
        cells.push([date, value]);
      }
      return { cells, max };
    },
  }).data;
}

export interface SkillLevelUp {
  skillId: string;
  name: string;
  from: number;
  to: number;
}

/** Skills that gained a level during the last `days` days, the biggest jump first. */
export function useSkillLevelUps(days = 14): SkillLevelUp[] | undefined {
  const today = useToday();
  const snapshot = useSkillsSnapshot();
  const curve = useSetting('xp.skill_curve');
  const since = addDays(today, -days);
  const before = useQuery({
    queryKey: [PROGRESS_ROOT, 'skill-xp-before', since],
    queryFn: () => getRepos().stats.skillXpUpTo(since),
  }).data;
  return useMemo(() => {
    if (!snapshot || !before) return undefined;
    return snapshot.skills
      .flatMap((skill) => {
        const status = snapshot.statuses.get(skill.id);
        if (!status || status.state === 'locked') return [];
        const from = skillLevelFromXp(before.get(skill.id) ?? 0, skill.maxLevel, curve);
        return status.info.level > from
          ? [{ skillId: skill.id, name: skill.name, from, to: status.info.level }]
          : [];
      })
      .sort((a, b) => b.to - b.from - (a.to - a.from));
  }, [snapshot, before, curve]);
}

/** One widget's options and a way to change some of them (written straight to the settings). */
export function useWidgetSettings<K extends keyof WidgetSettings>(
  id: K,
): [WidgetSettings[K], (patch: Partial<WidgetSettings[K]>) => void] {
  const all = useSetting('dashboard.widgets');
  const update = useCallback(
    (patch: Partial<WidgetSettings[K]>) => {
      const current = useSettingsStore.getState().settings['dashboard.widgets'];
      setSetting('dashboard.widgets', {
        ...current,
        [id]: { ...current[id], ...patch },
      }).catch(reportFailure('dashboard.widgets'));
    },
    [id],
  );
  return [all[id], update];
}
