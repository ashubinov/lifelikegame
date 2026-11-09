/**
 * Everything the habit screens need in ONE read: habits, their logs and the numbers derived from
 * them. Switching between the grid, a habit's page and Today's checklist never hits the database
 * again (docs/features/habits.md).
 */
import type { Repositories } from '@/db/instance';
import { buildHabitView, type HabitView } from '@/domain/habits/view';
import type { Settings } from '@/domain/settings/schema';
import type { LogicalDate } from '@/domain/time';

export interface HabitsSnapshot {
  /** Active habits in manual order. */
  views: HabitView[];
  /** Archived habits (their history stays viewable). */
  archived: HabitView[];
  /** Global freeze tokens held (max 3). */
  freezeTokens: number;
}

export async function loadHabitsSnapshot(
  repos: Pick<Repositories, 'habits' | 'profile'>,
  settings: Settings,
  today: LogicalDate,
): Promise<HabitsSnapshot> {
  const [habits, profile] = await Promise.all([
    repos.habits.list({ includeArchived: true }),
    repos.profile.get(),
  ]);
  const logs = await repos.habits.logsByHabit(habits.map((habit) => habit.id));
  const options = {
    today,
    weekStart: settings['general.week_start'],
    partialKeepsStreak: settings['habits.partial_keeps_streak'],
  };
  const views = habits.map((habit) =>
    buildHabitView(habit, logs.get(habit.id) ?? new Map(), options),
  );
  return {
    views: views.filter((view) => view.habit.archivedAt === null),
    archived: views.filter((view) => view.habit.archivedAt !== null),
    freezeTokens: profile.freezeTokens,
  };
}
