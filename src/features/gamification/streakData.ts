/**
 * Loads the data behind the global "active day" streak (docs/04-gamification.md §4.1): a logical
 * day is active when enough tasks AND habit logs were finished on it, and a day protected by a
 * freeze token (§4.3) counts as active too.
 */
import type { TxRepositories } from '@/db/instance';
import { activeDaysFromCounts } from '@/domain/gamification/streak';
import type { Settings } from '@/domain/settings/schema';
import type { LogicalDate } from '@/domain/time';

export interface ActivityDays {
  /** Finished tasks + `done` habit logs per logical date. */
  counts: Map<LogicalDate, number>;
  /** Days a freeze token protected. */
  frozen: Set<LogicalDate>;
  /** Days that count towards the streak. */
  active: Set<LogicalDate>;
}

type StreakRepos = Pick<TxRepositories, 'tasks' | 'habits' | 'closures'>;

/** Active days from raw counts and frozen days. */
export function buildActiveDays(
  counts: ReadonlyMap<LogicalDate, number>,
  frozen: ReadonlySet<LogicalDate>,
  minActions: number,
): Set<LogicalDate> {
  const active = activeDaysFromCounts(counts, minActions);
  for (const date of frozen) active.add(date);
  return active;
}

export async function loadActiveDays(
  repos: StreakRepos,
  settings: Settings,
): Promise<ActivityDays> {
  // One statement at a time, on purpose: this runs inside transactions, whose executor is not
  // behind the client's mutex. Concurrent statements would make the SQL plugin's pool open extra
  // connections and break connection affinity (docs/decisions.md, 2026-11-07).
  const taskCounts = await repos.tasks.completedCountsByDate();
  const habitCounts = await repos.habits.doneCountsByDate();
  const frozenDates = await repos.closures.frozenDates();
  const counts = new Map(taskCounts);
  for (const [date, n] of habitCounts) counts.set(date, (counts.get(date) ?? 0) + n);
  const frozen = new Set(frozenDates);
  return {
    counts,
    frozen,
    active: buildActiveDays(counts, frozen, settings['streak.min_actions']),
  };
}

/** The same days after one more action on `date` (to recompute the streak right after a completion). */
export function withExtraAction(
  days: ActivityDays,
  date: LogicalDate,
  settings: Settings,
): Set<LogicalDate> {
  const counts = new Map(days.counts);
  counts.set(date, (days.counts.get(date) ?? 0) + 1);
  return buildActiveDays(counts, days.frozen, settings['streak.min_actions']);
}
