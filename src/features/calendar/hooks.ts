/**
 * Query hooks for the calendar. Tasks in the visible range come from one query (and are
 * invalidated by every task event); goal deadlines, milestones and the habit overlay are derived
 * from the snapshots the Goals and Habits screens already use.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getRepos } from '@/db/instance';
import {
  deadlineToEvent,
  goalDeadlineToEvent,
  habitToEvent,
  milestoneToEvent,
  taskToEvent,
  type CalendarEvent,
} from '@/domain/calendar/mapping';
import { isScheduledOn } from '@/domain/habits/schedule';
import type { LogicalDate } from '@/domain/time';
import { addDays } from '@/domain/time';
import { TASKS_ROOT } from '@/services/queryInvalidation';
import { useGoalsSnapshot } from '../goals/hooks';
import { useHabitsSnapshot } from '../habits/hooks';
import { useSetting } from '../settings/hooks';

export interface DateRange {
  from: LogicalDate;
  to: LogicalDate;
}

export const calendarKeys = {
  tasks: (range: DateRange, includeDone: boolean) =>
    [TASKS_ROOT, 'calendar', range.from, range.to, includeDone] as const,
};

/** Every event of the visible range, ready for FullCalendar. */
export function useCalendarEvents(range: DateRange | null): CalendarEvent[] {
  const dayStartHour = useSetting('general.day_start_hour');
  const defaultDuration = useSetting('calendar.default_duration_minutes');
  const showCompleted = useSetting('calendar.show_completed');
  const showHabits = useSetting('calendar.show_habits');
  const goals = useGoalsSnapshot();
  const habits = useHabitsSnapshot();

  const data = useQuery({
    queryKey: calendarKeys.tasks(range ?? { from: '', to: '' }, showCompleted),
    enabled: range !== null,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      if (range === null) return { scheduled: [], due: [] };
      const { tasks } = getRepos();
      const [scheduled, due] = await Promise.all([
        tasks.listScheduledBetween(range.from, range.to, { includeDone: showCompleted }),
        tasks.listDueBetween(range.from, range.to),
      ]);
      return { scheduled, due };
    },
  }).data;

  return useMemo(() => {
    if (!range) return [];
    const colorOf = (goalId: string | null): string | null => {
      const goal = goalId ? goals?.goals.find((item) => item.id === goalId) : undefined;
      if (!goal) return null;
      return goal.color ?? goals?.areas.find((area) => area.id === goal.areaId)?.color ?? null;
    };
    const events: CalendarEvent[] = [];
    for (const task of data?.scheduled ?? []) {
      const event = taskToEvent(task, {
        dayStartHour,
        defaultDurationMinutes: defaultDuration,
        color: colorOf(task.goalId),
      });
      if (event) events.push(event);
    }
    for (const task of data?.due ?? []) {
      const event = deadlineToEvent(task);
      if (event) events.push(event);
    }
    for (const milestone of goals?.milestones ?? []) {
      const goal = goals?.goals.find((item) => item.id === milestone.goalId);
      if (!goal || goal.status === 'abandoned' || goal.status === 'archived') continue;
      if (milestone.dueDate && milestone.dueDate >= range.from && milestone.dueDate <= range.to) {
        const event = milestoneToEvent(milestone, colorOf(goal.id));
        if (event) events.push(event);
      }
    }
    for (const goal of goals?.goals ?? []) {
      if (goal.status !== 'active' && goal.status !== 'paused' && goal.status !== 'completed')
        continue;
      if (goal.targetDate && goal.targetDate >= range.from && goal.targetDate <= range.to) {
        const event = goalDeadlineToEvent(goal, colorOf(goal.id));
        if (event) events.push(event);
      }
    }
    if (showHabits) {
      for (const view of habits?.views ?? []) {
        for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
          if (view.habit.schedule.type === 'times_per_week') {
            // Open every day: only show the days that carry a log.
            const log = view.logs.get(date);
            if (log && (log.status === 'done' || log.status === 'partial')) {
              events.push(habitToEvent(view.habit, date, log.status === 'done'));
            }
            continue;
          }
          if (!isScheduledOn(view.habit, date)) continue;
          events.push(habitToEvent(view.habit, date, view.logs.get(date)?.status === 'done'));
        }
      }
    }
    return events;
  }, [range, data, goals, habits, dayStartHour, defaultDuration, showHabits]);
}
