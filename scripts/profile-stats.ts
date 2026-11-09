/**
 * Where does the Stats page spend its time? Builds two years of demo data in memory and times
 * every query and the whole load (`pnpm tsx scripts/profile-stats.ts`). A development aid for the
 * performance pass, not part of the app.
 */
import Database from 'better-sqlite3';
import { createRepositories } from '../src/db/instance';
import { defaultSettings } from '../src/domain/settings/schema';
import { addDays } from '../src/domain/time';
import { loadStats } from '../src/features/stats/load';
import { FakeClock } from '../tests/utils/FakeClock';
import { createSqliteDriver, applyMigrations } from '../tests/utils/sqlite';
import { createDbClient } from '../src/db/client';
import { generateDemoData } from './lib/demoData';

const TODAY = '2026-11-09';
const raw = new Database(':memory:');
raw.pragma('foreign_keys = ON');
applyMigrations(raw);
generateDemoData(raw, { today: TODAY, days: 730, seed: 42, timeZone: 'UTC', dayStartHour: 4 });
const repos = createRepositories(
  createDbClient(createSqliteDriver(raw)),
  new FakeClock(`${TODAY}T12:00:00.000Z`),
);

async function time<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const started = performance.now();
  const value = await fn();
  console.log(`${(performance.now() - started).toFixed(1).padStart(8)} ms  ${label}`);
  return value;
}

const from = addDays(TODAY, -729);
const bounds = { start: `${from}T00:00:00.000Z`, end: `${TODAY}T23:59:59.000Z` };
for (let round = 1; round <= 2; round += 1) {
  console.log(`--- round ${String(round)}`);
  await time('xpByDayReason (2y)', () => repos.stats.xpByDayReason(from, TODAY));
  await time('xpTotalBefore', () => repos.stats.xpTotalBefore(from));
  await time('taskDayRows (2y)', () => repos.stats.taskDayRows(from, TODAY));
  await time('completions (2y)', () => repos.stats.completions(from, TODAY));
  await time('focusMinutes', () => repos.stats.focusMinutes(bounds));
  await time('timeRows (2y)', () => repos.stats.timeRows(from, TODAY, bounds));
  await time('goalSnapshots (2y)', () => repos.stats.goalSnapshots(from, TODAY));
  await time('reviews (2y)', () => repos.stats.reviews(from, TODAY));
  await time('levelHistory', () => repos.xp.levelHistory());
  await time('habits.list+logs', async () => {
    const habits = await repos.habits.list({ includeArchived: true });
    return repos.habits.logsByHabit(
      habits.map((habit) => habit.id),
      from,
    );
  });
  await time('tasks.completedCountsByDate', () => repos.tasks.completedCountsByDate());
  await time('loadStats default (30d)', () =>
    loadStats(repos, { settings: defaultSettings(), today: TODAY, timeZone: 'UTC' }),
  );
  await time('loadStats year', () =>
    loadStats(repos, {
      settings: { ...defaultSettings(), 'stats.range': { preset: 'year', from: null, to: null } },
      today: TODAY,
      timeZone: 'UTC',
    }),
  );
  await time('loadStats all', () =>
    loadStats(repos, {
      settings: { ...defaultSettings(), 'stats.range': { preset: 'all', from: null, to: null } },
      today: TODAY,
      timeZone: 'UTC',
    }),
  );
}
