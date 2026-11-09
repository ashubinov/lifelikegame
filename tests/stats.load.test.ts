import { beforeAll, describe, expect, it } from 'vitest';
import { createRepositories, type Repositories } from '@/db/instance';
import { defaultSettings, type Settings } from '@/domain/settings/schema';
import { addDays } from '@/domain/time';
import { loadStats, type StatsData } from '@/features/stats/load';
import { generateDemoData } from '../scripts/lib/demoData';
import { FakeClock } from './utils/FakeClock';
import type { SqlDriver } from '@/db/client';
import { createTestDb, type TestDb } from './utils/sqlite';

const TODAY = '2026-11-09';

/** Counts every statement that reaches the database. */
function countingDriver(): { count: () => number; wrap: (driver: SqlDriver) => SqlDriver } {
  let statements = 0;
  return {
    count: () => statements,
    wrap: (driver) => ({
      ...driver,
      select: (sql, params) => {
        statements += 1;
        return driver.select(sql, params);
      },
      execute: (sql, params) => {
        statements += 1;
        return driver.execute(sql, params);
      },
    }),
  };
}

function demoStack(
  days: number,
  wrapDriver?: (driver: SqlDriver) => SqlDriver,
): { t: TestDb; repos: Repositories } {
  const t = createTestDb({ wrapDriver });
  const clock = new FakeClock(`${TODAY}T12:00:00.000Z`);
  const repos = createRepositories(t.db, clock);
  generateDemoData(t.raw, { today: TODAY, days, seed: 42, timeZone: 'UTC', dayStartHour: 4 });
  return { t, repos };
}

/**
 * The fastest of a few runs. The whole suite runs in parallel workers on a busy machine, and one
 * run can be several times slower than the same code alone; the budget is about the code.
 */
async function bestOf(runs: number, fn: () => Promise<unknown>): Promise<number> {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < runs; i += 1) {
    const started = performance.now();
    await fn();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}

function settings(patch: Partial<Settings> = {}): Settings {
  return { ...defaultSettings(), ...patch };
}

const ctx = (
  patch: Partial<Settings> = {},
): { settings: Settings; today: string; timeZone: string } => ({
  settings: settings(patch),
  today: TODAY,
  timeZone: 'UTC',
});

describe('loadStats on two years of demo data', () => {
  let stack: ReturnType<typeof demoStack>;
  let data: StatsData;
  let elapsed = 0;

  beforeAll(async () => {
    stack = demoStack(730);
    data = await loadStats(stack.repos, ctx());
    elapsed = await bestOf(5, () => loadStats(stack.repos, ctx()));
  });

  it('loads the page in under 500 ms (docs/features/stats-and-dashboard.md)', () => {
    expect(elapsed).toBeLessThan(500);
  });

  it('resolves the default 30-day range with a previous period of the same length', () => {
    expect(data.range).toEqual({ from: addDays(TODAY, -29), to: TODAY });
    expect(data.previous).toEqual({ from: addDays(TODAY, -59), to: addDays(TODAY, -30) });
    expect(data.granularity).toBe('day');
    expect(data.empty).toBe(false);
  });

  it('XP in the KPI equals the XP the stacked chart shows and the ledger holds', () => {
    const kpi = data.kpis.find((item) => item.id === 'xp');
    const ledger = stack.t.raw
      .prepare(
        `SELECT SUM(amount) AS total FROM xp_events
          WHERE reverted_at IS NULL AND counts_for_profile = 1 AND logical_date BETWEEN ? AND ?`,
      )
      .get(data.range.from, data.range.to) as { total: number };
    expect(kpi?.value).toBe(ledger.total);
    expect(data.xp.total).toBe(ledger.total);
    expect(kpi?.delta).not.toBeNull();
  });

  it('counts finished tasks like the database does', () => {
    const row = stack.t.raw
      .prepare(
        `SELECT COUNT(*) AS n FROM tasks
          WHERE status = 'done' AND deleted_at IS NULL AND parent_task_id IS NULL
            AND completed_date BETWEEN ? AND ?`,
      )
      .get(data.range.from, data.range.to) as { n: number };
    expect(data.kpis.find((item) => item.id === 'tasks_done')?.value).toBe(row.n);
    expect(data.tasks.totalDone).toBe(row.n);
    const rate = data.kpis.find((item) => item.id === 'completion_rate')?.value ?? -1;
    expect(rate).toBeGreaterThan(0);
    expect(rate).toBeLessThanOrEqual(1);
  });

  it('draws the XP heatmap over the 365 days that end today', () => {
    expect(data.heatmap.cells).toHaveLength(365);
    expect(data.heatmap.cells.at(-1)?.[0]).toBe(TODAY);
    expect(data.heatmap.max).toBeGreaterThan(0);
  });

  it('builds the remaining charts from the data', () => {
    expect(data.level.points.at(-1)?.total).toBeGreaterThan(0);
    expect(data.hours.cells.length).toBeGreaterThan(5);
    expect(data.timeRows.length).toBeGreaterThan(0);
    expect(data.habits.habits.length).toBeGreaterThan(3);
    expect(data.radarSkills.length).toBeGreaterThan(2);
    expect(data.goalLines.lines.length).toBeGreaterThan(0);
    expect(data.mood.mood.some((value) => value !== null)).toBe(true);
    expect(data.names.goals.size).toBeGreaterThan(0);
  });

  it('the year range switches to weekly buckets, "all" to monthly', async () => {
    const year = await loadStats(
      stack.repos,
      ctx({ 'stats.range': { preset: 'year', from: null, to: null } }),
    );
    expect(year.granularity).toBe('week');
    expect(year.xp.keys.length).toBeGreaterThan(50);

    const all = await loadStats(
      stack.repos,
      ctx({ 'stats.range': { preset: 'all', from: null, to: null } }),
    );
    expect(all.granularity).toBe('month');
    expect(all.previous).toBeNull();
    expect(all.kpis.every((kpi) => kpi.delta === null)).toBe(true);
    expect(all.range.from).toBe(addDays(TODAY, -729));
  });

  it('can switch the comparison off', async () => {
    const off = await loadStats(stack.repos, ctx({ 'stats.compare': false }));
    expect(off.previous).toBeNull();
    expect(off.kpis.every((kpi) => kpi.delta === null)).toBe(true);
  });

  it('the year and all-time ranges stay fast too', async () => {
    // The 500 ms budget is for the default view; these only guard against something pathological
    // (the suite runs in parallel on a busy machine, so the bound is loose).
    for (const preset of ['year', 'all'] as const) {
      const best = await bestOf(3, () =>
        loadStats(stack.repos, ctx({ 'stats.range': { preset, from: null, to: null } })),
      );
      expect(best, preset).toBeLessThan(2000);
    }
  });
});

describe('the number of statements does not depend on how much data there is', () => {
  it('runs the same queries for a month of data and for two years', async () => {
    const small = countingDriver();
    const large = countingDriver();
    const a = demoStack(30, small.wrap);
    const b = demoStack(730, large.wrap);
    const before = [small.count(), large.count()];
    await loadStats(a.repos, ctx());
    await loadStats(b.repos, ctx());
    const used = [small.count() - (before[0] ?? 0), large.count() - (before[1] ?? 0)];
    // No N+1: one query per kind of data, however many rows there are.
    expect(used[1]).toBe(used[0]);
    expect(used[1]).toBeLessThan(45);
  });
});

describe('loadStats on an empty installation', () => {
  it('reports an empty state without failing', async () => {
    const t = createTestDb();
    const clock = new FakeClock(`${TODAY}T12:00:00.000Z`);
    const repos = createRepositories(t.db, clock);
    const data = await loadStats(repos, ctx());
    expect(data.empty).toBe(true);
    expect(data.kpis).toHaveLength(8);
    expect(data.xp.total).toBe(0);
    expect(data.tasks.totalDone).toBe(0);
    expect(data.heatmap.max).toBe(0);
    expect(data.goalLines.lines).toEqual([]);
  });
});
