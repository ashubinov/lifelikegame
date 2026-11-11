/**
 * The reminder scheduler (docs/features/notifications-tray-hotkeys.md "Notifications").
 *
 *  - `sync()` plans reminders from tasks, habits and settings (`domain/reminders/plan.ts`) and
 *    keeps the `reminders` table in step: new ones are inserted once (by `dedupe_key`), pending
 *    ones whose reason disappeared (the task got done, the toggle was turned off) are removed.
 *  - `tick()` runs every 30 s and on resume: due reminders are delivered, held through quiet hours
 *    or a pause, skipped when missed by more than 15 minutes, or dropped when stale.
 *  - At delivery each reminder is checked again and worded (`resolve`): a habit that was logged
 *    meanwhile, a review already written or a streak that is safe produce no notification.
 *
 * Everything with side effects is injected, so the whole loop runs in tests with a fake clock.
 */
import type { Repositories } from '@/db/instance';
import type { Reminder } from '@/db/repositories/remindersRepo';
import { computeStreak } from '@/domain/gamification/streak';
import {
  decideDelivery,
  instantOn,
  planReminders,
  type PlanHabit,
  type PlanTask,
} from '@/domain/reminders/plan';
import { reviewPeriod, weekdayNumber } from '@/domain/reviews/periods';
import type { Settings } from '@/domain/settings/schema';
import { addDays, getLogicalDate, type Clock, type LogicalDate } from '@/domain/time';
import { loadActiveDays } from '@/features/gamification/streakData';
import type { DomainEventMap, EventBus } from './bus';
import type { NotifyButton } from './system';

export const SCHEDULER_TICK_MS = 30_000;
/** A gap this long between ticks means the computer slept: re-plan before delivering. */
const RESUME_GAP_MS = 2 * 60_000;
/** Handled reminders are forgotten after a week. */
const KEEP_HANDLED_MS = 7 * 86_400_000;
const SYNC_DEBOUNCE_MS = 1_500;

export type Translate = (key: string, options?: Record<string, unknown>) => string;

export interface SchedulerDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
  t: Translate;
  /** Shows a notification; resolves `false` when it could not be shown. */
  notify: (input: {
    id: string;
    title: string;
    body: string;
    buttons: NotifyButton[];
  }) => Promise<boolean>;
  /** Notifications paused from the tray until this instant (`null`: not paused). */
  pausedUntil: () => Date | null;
  onError?: (error: unknown) => void;
}

export interface Resolved {
  title: string;
  body: string;
}

export const SNOOZE_ACTIONS = ['snooze:10', 'snooze:60', 'snooze:tomorrow'] as const;
export type SnoozeAction = (typeof SNOOZE_ACTIONS)[number];

/** Events after which the plan may differ. */
const RESYNC_EVENTS = [
  'task.created',
  'task.updated',
  'task.completed',
  'task.uncompleted',
  'task.deleted',
  'task.restored',
  'recurrence.materialized',
  'habit.created',
  'habit.updated',
  'habit.deleted',
  'habit.restored',
  'day.closed',
] as const satisfies readonly (keyof DomainEventMap)[];

const RESYNC_SETTING_PREFIXES = ['notifications.', 'reviews.', 'general.'];

export function createScheduler(deps: SchedulerDeps) {
  const { repos, clock, getSettings, timeZone, t } = deps;
  let syncing: Promise<void> | null = null;
  let ticking: Promise<number> | null = null;

  const todayOf = (): LogicalDate =>
    getLogicalDate(clock.now(), getSettings()['general.day_start_hour'], timeZone);

  async function planInputs(
    today: LogicalDate,
  ): Promise<{ tasks: PlanTask[]; habits: PlanHabit[] }> {
    const from = addDays(today, -1);
    const to = addDays(today, 3);
    const scheduled = await repos.tasks.listScheduledBetween(from, to);
    const due = await repos.tasks.listDueBetween(from, to);
    const byId = new Map<string, PlanTask>();
    for (const task of [...scheduled, ...due]) {
      byId.set(task.id, {
        id: task.id,
        title: task.title,
        scheduledDate: task.scheduledDate,
        scheduledTime: task.scheduledTime,
        dueDate: task.dueDate,
      });
    }
    const habits = (await repos.habits.list()).map((habit) => ({
      id: habit.id,
      title: habit.title,
      reminderTime: habit.reminderTime,
      schedule: habit.schedule,
      startDate: habit.startDate,
    }));
    return { tasks: [...byId.values()], habits };
  }

  async function runSync(): Promise<void> {
    const settings = getSettings();
    const today = todayOf();
    const { tasks, habits } = await planInputs(today);
    const planned = planReminders({
      today,
      timeZone,
      settings,
      weeklyDay: weekdayNumber(settings['reviews.weekly_day']),
      tasks,
      habits,
    });
    const wanted = new Set(planned.map((r) => r.dedupeKey));
    const stale = (await repos.reminders.listPendingGenerated()).filter(
      (r) => r.dedupeKey !== null && !wanted.has(r.dedupeKey),
    );
    const known = await repos.reminders.knownKeys([...wanted]);
    const fresh = planned.filter((r) => !known.has(r.dedupeKey));
    if (stale.length === 0 && fresh.length === 0) return;
    await repos.inTx(async (r) => {
      await r.reminders.deleteMany(stale.map((x) => x.id));
      for (const reminder of fresh) await r.reminders.insertPlanned(reminder);
      await r.reminders.pruneHandled(new Date(clock.now().getTime() - KEEP_HANDLED_MS));
    });
  }

  /** Re-plans now. Concurrent calls share one run. */
  function sync(): Promise<void> {
    syncing ??= runSync().finally(() => {
      syncing = null;
    });
    return syncing;
  }

  async function countToday(today: LogicalDate): Promise<number> {
    return (await repos.tasks.listRollable(today)).filter((task) => task.parentTaskId === null)
      .length;
  }

  /** Checks a due reminder again and words it; `null` = it no longer matters. */
  async function resolve(reminder: Reminder): Promise<Resolved | null> {
    const date = reminder.date ?? todayOf();
    switch (reminder.kind) {
      case 'task_time':
      case 'deadline': {
        const task = reminder.entityId ? await repos.tasks.get(reminder.entityId) : undefined;
        if (task?.deletedAt !== null) return null;
        if (task.status === 'done' || task.status === 'cancelled') return null;
        if (reminder.kind === 'task_time') {
          return {
            title: task.title,
            body: task.scheduledTime
              ? t('shell:notify.task_time', { time: task.scheduledTime })
              : t('shell:notify.task_soon'),
          };
        }
        const dueToday = task.dueDate === todayOf();
        return {
          title: task.title,
          body: t(dueToday ? 'shell:notify.deadline_today' : 'shell:notify.deadline_tomorrow'),
        };
      }
      case 'habit': {
        const habit = reminder.entityId ? await repos.habits.get(reminder.entityId) : undefined;
        if (habit?.deletedAt !== null || habit.archivedAt !== null) return null;
        if (await repos.habits.getLog(habit.id, date)) return null;
        return { title: habit.title, body: t('shell:notify.habit') };
      }
      case 'morning_plan': {
        const count = await countToday(date);
        if (count === 0) return null;
        return {
          title: t('shell:notify.morning_title'),
          body: t('shell:notify.morning_body', { count }),
        };
      }
      case 'evening_review': {
        if (await repos.reviews.find('daily', date)) return null;
        return { title: t('shell:notify.evening_title'), body: t('shell:notify.evening_body') };
      }
      case 'weekly_review': {
        const period = reviewPeriod('weekly', date, getSettings()['general.week_start']);
        if (await repos.reviews.find('weekly', period.start)) return null;
        return { title: t('shell:notify.weekly_title'), body: t('shell:notify.weekly_body') };
      }
      case 'streak_risk': {
        const days = await loadActiveDays(repos, getSettings());
        const streak = computeStreak(days.active, date);
        if (streak.activeToday || streak.current < 3) return null;
        return {
          title: t('shell:notify.streak_title', { count: streak.current }),
          body: t('shell:notify.streak_body'),
        };
      }
      case 'custom':
        return { title: reminder.title, body: reminder.body };
    }
  }

  function snoozeButtons(): NotifyButton[] {
    return [
      { label: t('shell:notify.snooze_10'), action: 'snooze:10' },
      { label: t('shell:notify.snooze_60'), action: 'snooze:60' },
      { label: t('shell:notify.snooze_tomorrow'), action: 'snooze:tomorrow' },
    ];
  }

  async function runTick(): Promise<number> {
    const settings = getSettings();
    const now = clock.now();
    const due = await repos.reminders.listDue(now);
    let delivered = 0;
    for (const reminder of due) {
      const fireAt = new Date(reminder.effectiveAt);
      const staleAt = reminder.staleAt
        ? new Date(reminder.staleAt)
        : new Date(fireAt.getTime() + 3_600_000);
      const decision = decideDelivery(
        // A snoozed reminder counts from its snooze, so it is never "missed".
        {
          fireAt,
          staleAt: reminder.snoozedUntil
            ? new Date(Math.max(staleAt.getTime(), fireAt.getTime() + 3_600_000))
            : staleAt,
        },
        {
          now,
          timeZone,
          quiet: {
            enabled: settings['notifications.quiet_hours_enabled'],
            start: settings['notifications.quiet_start'],
            end: settings['notifications.quiet_end'],
          },
          pausedUntil: deps.pausedUntil(),
        },
      );
      if (decision === 'wait' || decision === 'hold') continue;
      if (decision === 'skip' || decision === 'drop') {
        await repos.reminders.mark(reminder.id, decision === 'skip' ? 'skipped' : 'dropped');
        continue;
      }
      const text = await resolve(reminder);
      if (!text) {
        await repos.reminders.mark(reminder.id, 'dropped');
        continue;
      }
      // Marked first: a second tick (or window) can never show it twice.
      if (!(await repos.reminders.mark(reminder.id, 'delivered', text))) continue;
      const shown = await deps.notify({
        id: reminder.id,
        title: text.title,
        body: text.body,
        buttons: snoozeButtons(),
      });
      if (shown) delivered += 1;
    }
    return delivered;
  }

  /** Delivers what is due. Concurrent calls share one run. Returns how many were shown. */
  function tick(): Promise<number> {
    ticking ??= runTick().finally(() => {
      ticking = null;
    });
    return ticking;
  }

  /** Puts a delivered reminder back for later (toast buttons or the in-app list). */
  async function snooze(id: string, action: SnoozeAction): Promise<void> {
    const now = clock.now();
    let until: Date;
    if (action === 'snooze:10') until = new Date(now.getTime() + 10 * 60_000);
    else if (action === 'snooze:60') until = new Date(now.getTime() + 60 * 60_000);
    else {
      const settings = getSettings();
      until = instantOn(
        addDays(todayOf(), 1),
        settings['notifications.morning_time'],
        settings['general.day_start_hour'],
        timeZone,
      );
    }
    await repos.reminders.snooze(id, until);
  }

  return {
    sync,
    tick,
    resolve,
    snooze,

    /**
     * Plans and delivers now, then every 30 s, after relevant changes (debounced) and when the
     * computer wakes up. Returns a stop function.
     */
    start(target: Window = window): () => void {
      const onError = deps.onError ?? (() => undefined);
      let lastTick = clock.now().getTime();
      let debounce: ReturnType<typeof setTimeout> | undefined;
      const syncThenTick = (): void => {
        sync()
          .then(() => tick())
          .catch(onError);
      };
      const scheduleSync = (): void => {
        clearTimeout(debounce);
        debounce = setTimeout(syncThenTick, SYNC_DEBOUNCE_MS);
      };
      const onInterval = (): void => {
        const now = clock.now().getTime();
        const slept = now - lastTick > RESUME_GAP_MS;
        lastTick = now;
        if (slept) syncThenTick();
        else tick().catch(onError);
      };
      syncThenTick();
      const timer = setInterval(onInterval, SCHEDULER_TICK_MS);
      const offs = RESYNC_EVENTS.map((type) => deps.bus.on(type, scheduleSync));
      offs.push(
        deps.bus.on('settings.changed', (event) => {
          if (RESYNC_SETTING_PREFIXES.some((prefix) => event.key.startsWith(prefix))) {
            scheduleSync();
          }
        }),
        deps.bus.on('review.saved', scheduleSync),
      );
      const onVisible = (): void => {
        if (target.document.visibilityState === 'visible') onInterval();
      };
      target.addEventListener('focus', onInterval);
      target.document.addEventListener('visibilitychange', onVisible);
      return () => {
        clearInterval(timer);
        clearTimeout(debounce);
        for (const off of offs) off();
        target.removeEventListener('focus', onInterval);
        target.document.removeEventListener('visibilitychange', onVisible);
      };
    },
  };
}

export type Scheduler = ReturnType<typeof createScheduler>;
