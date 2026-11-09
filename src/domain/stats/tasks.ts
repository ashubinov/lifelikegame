/**
 * Task charts: finished tasks and the completion rate per bucket, and the weekday × hour grid of
 * when tasks get finished.
 */
import { formatInTimeZone } from 'date-fns-tz';
import { isoWeekday, type WeekStart } from '../time';
import { bucketKeys, sumIntoBuckets } from './buckets';
import type { DateRange, Granularity } from './range';
import type { CompletionRow, HourMatrixView, TaskDayRow, TasksView } from './types';

/** Tasks that were on a day's plan: finished that day, carried on at its close, or still open. */
export function plannedOf(row: Pick<TaskDayRow, 'done' | 'open' | 'rolled'>): number {
  return row.done + row.open + row.rolled;
}

export function buildTasksView(
  rows: readonly TaskDayRow[],
  range: DateRange,
  granularity: Granularity,
  weekStart: WeekStart,
): TasksView {
  const keys = bucketKeys(range, granularity, weekStart);
  const done = sumIntoBuckets(
    rows.map((row) => [row.date, row.done]),
    range,
    granularity,
    weekStart,
  );
  const planned = sumIntoBuckets(
    rows.map((row) => [row.date, plannedOf(row)]),
    range,
    granularity,
    weekStart,
  );
  const rate = keys.map((_, index) => {
    const p = planned[index] ?? 0;
    return p > 0 ? Math.min(1, (done[index] ?? 0) / p) : null;
  });
  return {
    granularity,
    keys,
    done,
    planned,
    rate,
    totalDone: done.reduce((a, b) => a + b, 0),
    csv: {
      name: 'tasks-completed',
      header: ['period_start', 'done', 'planned', 'completion_rate_pct'],
      rows: keys.map((key, index) => [
        key,
        done[index] ?? 0,
        planned[index] ?? 0,
        rate[index] === null || rate[index] === undefined
          ? null
          : Math.round((rate[index] ?? 0) * 1000) / 10,
      ]),
    },
  };
}

/** Week rows in display order, as ISO weekdays (Monday = 1). */
export function weekdayOrder(weekStart: WeekStart): number[] {
  const first = weekStart === 'monday' ? 1 : weekStart === 'sunday' ? 7 : 6;
  return Array.from({ length: 7 }, (_, index) => ((first - 1 + index) % 7) + 1);
}

/**
 * 7 × 24 grid of finished tasks. The weekday is the one of the logical date (a task finished at
 * 01:30 belongs to the day before), and the hour axis starts at the day-start hour so each row
 * reads from the beginning of the logical day to its end.
 */
export function buildHourMatrix(
  rows: readonly CompletionRow[],
  dayStartHour: number,
  timeZone: string,
  weekStart: WeekStart,
): HourMatrixView {
  const hours = Array.from({ length: 24 }, (_, index) => (dayStartHour + index) % 24);
  const weekdays = weekdayOrder(weekStart);
  const column = new Map(hours.map((hour, index) => [hour, index]));
  const row = new Map(weekdays.map((weekday, index) => [weekday, index]));
  const counts = new Map<number, number>();
  for (const completion of rows) {
    const hour = Number(formatInTimeZone(new Date(completion.completedAt), timeZone, 'H'));
    const x = column.get(hour);
    const y = row.get(isoWeekday(completion.completedDate));
    if (x === undefined || y === undefined) continue;
    const key = y * 24 + x;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const cells: [number, number, number][] = [];
  let max = 0;
  for (const [key, count] of counts) {
    cells.push([key % 24, Math.floor(key / 24), count]);
    max = Math.max(max, count);
  }
  cells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return {
    hours,
    weekdays,
    cells,
    max,
    csv: {
      name: 'productivity-by-hour',
      header: ['iso_weekday', 'hour', 'tasks_done'],
      rows: cells.map(([x, y, count]) => [weekdays[y] ?? 0, hours[x] ?? 0, count]),
    },
  };
}
