/**
 * Read model for the profile's progress: total XP, level, today's XP and the global streak.
 * Everything is derived from the ledger and the tasks table; nothing here is stored.
 */
import type { TxRepositories } from '@/db/instance';
import { getLevelInfo, type LevelInfo } from '@/domain/gamification/levels';
import {
  activeDaysFromCounts,
  computeStreak,
  streakBefore,
  type StreakInfo,
} from '@/domain/gamification/streak';
import { computeTaskXp } from '@/domain/gamification/xp';
import type { Settings } from '@/domain/settings/schema';
import type { Difficulty, Task } from '@/domain/tasks/types';
import type { LogicalDate } from '@/domain/time';
import { levelCurveFromSettings, xpRulesFromSettings } from './rules';

export interface Progress {
  totalXp: number;
  level: LevelInfo;
  xpToday: number;
  streak: StreakInfo;
  /** The run that counts for today's streak bonus (ends yesterday). */
  streakBeforeToday: number;
  /** Tasks already finished today, by difficulty (anti-farm input for the XP preview). */
  doneTodayByDifficulty: Partial<Record<Difficulty, number>>;
}

type ProgressRepos = Pick<TxRepositories, 'xp' | 'tasks'>;

export async function loadProgress(
  repos: ProgressRepos,
  settings: Settings,
  today: LogicalDate,
): Promise<Progress> {
  const [totalXp, xpToday, highest, counts, byDifficulty] = await Promise.all([
    repos.xp.totalProfileXp(),
    repos.xp.profileXpOn(today),
    repos.xp.highestLevelReached(),
    repos.tasks.completedCountsByDate(),
    repos.tasks.countDoneByDifficultyOn(today),
  ]);
  const active = activeDaysFromCounts(counts, settings['streak.min_actions']);
  return {
    totalXp,
    xpToday,
    level: getLevelInfo(totalXp, {
      curve: levelCurveFromSettings(settings),
      highestLevelEver: highest,
      allowDelevel: settings['gamification.allow_delevel'],
    }),
    streak: computeStreak(active, today),
    streakBeforeToday: streakBefore(active, today),
    doneTodayByDifficulty: Object.fromEntries(byDifficulty),
  };
}

/**
 * "≈ 22 XP" in the task detail: what completing the task *now* would award. For a task that is
 * already finished, the caller shows the real reward instead.
 */
export function previewTaskXp(
  task: Pick<Task, 'difficulty' | 'xpOverride' | 'dueDate'>,
  progress: Progress | undefined,
  settings: Settings,
  today: LogicalDate,
): number {
  return computeTaskXp(
    {
      difficulty: task.difficulty,
      xpOverride: task.xpOverride,
      dueDate: task.dueDate,
      completedDate: today,
      streakDays: progress?.streakBeforeToday ?? 0,
      sameDifficultyDoneToday: progress?.doneTodayByDifficulty[task.difficulty] ?? 0,
    },
    xpRulesFromSettings(settings),
  ).amount;
}
