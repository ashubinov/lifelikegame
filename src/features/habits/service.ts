/**
 * Habit actions (docs/01-architecture.md §2): load state through repositories, let the pure domain
 * decide, persist everything in ONE transaction, then announce the result on the bus. Every action
 * that makes sense to take back records an undo entry.
 *
 * Logging is the heart of it: one log per habit and day, one ledger event for its XP and — when
 * the log completes a streak of 7 / 30 / 100 / 365 — a second one for the milestone bonus. Both
 * are tied to the log row (`source_type = 'habit_log'`), so changing or clearing the log reverts
 * exactly what it earned.
 *
 * Built from injected dependencies so tests can drive it with a fake clock and an in-memory
 * database; `actions.ts` binds the real ones.
 */
import type { Repositories, TxRepositories } from '@/db/instance';
import { computeHabitXp, streakMilestoneXp } from '@/domain/gamification/habits';
import type { LevelUp } from '@/domain/gamification/levels';
import { computeStreak, streakBefore } from '@/domain/gamification/streak';
import { canLogOn, statusForValue } from '@/domain/habits/logs';
import { isScheduledOn } from '@/domain/habits/schedule';
import { completesPeriod, computeHabitStreak, isPeriodCounted } from '@/domain/habits/streak';
import {
  habitPatchSchema,
  newHabitSchema,
  normalizeTarget,
  type Habit,
  type HabitLog,
  type HabitLogStatus,
  type HabitPatch,
  type LogMap,
  type NewHabitInput,
} from '@/domain/habits/types';
import type { Settings } from '@/domain/settings/schema';
import { computeReorder, orderAfter, type OrderedItem } from '@/domain/tasks/ordering';
import { getLogicalDate, type Clock, type LogicalDate } from '@/domain/time';
import type { DomainEventMap, EventBus } from '@/services/bus';
import type { UndoStack } from '@/services/undo';
import { announceAward, announceRevert, awardProfileXp } from '../gamification/award';
import { xpRulesFromSettings } from '../gamification/rules';
import {
  announceSkillAward,
  awardSkillShares,
  mergeSkillAwards,
  NO_SKILL_AWARD,
  type SkillAwardResult,
} from '../gamification/skillAward';
import { loadActiveDays } from '../gamification/streakData';
import { HABIT_PENALTY_SOURCE, habitPenaltySourceId } from '../gamification/penalties';
import { assertSkillsLinkable } from '../skills/links';

export type HabitErrorCode =
  | 'not_found'
  | 'goal_not_found'
  | 'archived'
  | 'out_of_range'
  | 'before_start'
  | 'not_scheduled'
  | 'frozen';

export class HabitError extends Error {
  constructor(
    readonly code: HabitErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'HabitError';
  }
}

export interface HabitServiceDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
  undo: UndoStack;
}

export interface ActionOptions {
  /** Set to `false` for the redo/undo closures themselves, so they do not record entries. */
  record?: boolean;
}

/** What a caller may say about a log. Omitted fields keep the stored value. */
export interface LogRequest {
  /** The amount for count / duration habits (default: the full target). Boolean habits ignore it. */
  value?: number;
  note?: string | null;
  /** A deliberate pass: neither done nor missed. */
  skip?: boolean;
}

export interface LogOutcome {
  /** `false` when the request matched what was stored (nothing happened). */
  changed: boolean;
  habit: Habit;
  /** The log after the action; `null` when it was cleared (or never existed). */
  log: HabitLog | null;
  previous: HabitLog | null;
  /** Profile XP this log earned now (the milestone bonus included). */
  xp: number;
  bonusXp: number;
  milestone: number | null;
  /** Profile XP taken back from the log's previous state. */
  xpReverted: number;
  levelUp: LevelUp | null;
  totalXp: number;
  /** The share of this log's XP that went to the habit's skill. */
  skillAward: SkillAwardResult;
}

type HabitColumns = Parameters<TxRepositories['habits']['update']>[1];

const MAX_VALUE = 100_000;

export function createHabitService(deps: HabitServiceDeps) {
  const { repos, clock, getSettings, timeZone, bus, undo } = deps;

  const todayOf = (): LogicalDate =>
    getLogicalDate(clock.now(), getSettings()['general.day_start_hour'], timeZone);

  async function requireHabit(r: Pick<TxRepositories, 'habits'>, id: string): Promise<Habit> {
    const habit = await r.habits.get(id);
    if (habit?.deletedAt === null) return habit;
    throw new HabitError('not_found', `Habit ${id} not found`);
  }

  async function requireGoal(r: Pick<TxRepositories, 'goals'>, goalId: string): Promise<void> {
    const goal = await r.goals.get(goalId);
    if (goal?.deletedAt !== null)
      throw new HabitError('goal_not_found', `Goal ${goalId} not found`);
  }

  // ---- Create / edit / archive / delete -----------------------------------------------------

  async function createHabit(input: NewHabitInput, options: ActionOptions = {}): Promise<Habit> {
    const valid = newHabitSchema.parse(input);
    const kind = valid.kind ?? 'boolean';
    const habit = await repos.inTx(async (r) => {
      if (valid.goalId) await requireGoal(r, valid.goalId);
      if (valid.skillId) await assertSkillsLinkable(r, getSettings(), [valid.skillId]);
      const sortOrder = orderAfter(await r.habits.maxSortOrder());
      const id = await r.habits.insert({
        title: valid.title,
        description: valid.description,
        kind,
        targetValue: normalizeTarget(kind, valid.targetValue),
        schedule: valid.schedule ?? { type: 'daily' },
        difficulty: valid.difficulty ?? getSettings()['tasks.default_difficulty'],
        goalId: valid.goalId,
        skillId: valid.skillId,
        reminderTime: valid.reminderTime,
        color: valid.color,
        icon: valid.icon,
        source: valid.source,
        proposalId: valid.proposalId,
        startDate: valid.startDate ?? todayOf(),
        sortOrder,
      });
      return requireHabit(r, id);
    });
    bus.emit({ type: 'habit.created', habitId: habit.id });
    if (options.record !== false) {
      undo.push({
        kind: 'habit_created',
        params: { title: habit.title },
        undo: () => deleteHabit(habit.id, { record: false }),
        redo: () => restoreHabit(habit.id, { record: false }),
      });
    }
    return habit;
  }

  /** Re-derives `done` / `partial` for stored logs after the kind or target changed. */
  async function restatusLogs(
    r: TxRepositories,
    habit: Habit,
  ): Promise<{ id: string; from: HabitLogStatus; to: HabitLogStatus }[]> {
    const changes: { id: string; from: HabitLogStatus; to: HabitLogStatus }[] = [];
    for (const log of await r.habits.listLogs(habit.id)) {
      if (log.status !== 'done' && log.status !== 'partial') continue;
      const next = statusForValue(habit.kind, habit.targetValue, log.value) ?? log.status;
      if (next !== log.status) {
        await r.habits.updateLog(log.id, { status: next });
        changes.push({ id: log.id, from: log.status, to: next });
      }
    }
    return changes;
  }

  async function writeColumns(
    id: string,
    columns: HabitColumns,
    statusChanges: readonly { id: string; status: HabitLogStatus }[] = [],
  ): Promise<void> {
    await repos.inTx(async (r) => {
      await requireHabit(r, id);
      await r.habits.update(id, columns);
      for (const change of statusChanges)
        await r.habits.updateLog(change.id, { status: change.status });
    });
    bus.emit({ type: 'habit.updated', habitId: id });
  }

  async function updateHabit(
    id: string,
    patch: HabitPatch,
    options: ActionOptions = {},
  ): Promise<Habit> {
    const valid = habitPatchSchema.parse(patch);
    const outcome = await repos.inTx(async (r) => {
      const current = await requireHabit(r, id);
      const forward: Record<string, unknown> = {};
      const inverse: Record<string, unknown> = {};
      for (const [key, rawValue] of Object.entries(valid)) {
        const value: unknown = rawValue;
        const previous = current[key as keyof Habit];
        if (value !== undefined && JSON.stringify(value) !== JSON.stringify(previous)) {
          forward[key] = value;
          inverse[key] = previous;
        }
      }
      if (typeof forward.goalId === 'string') await requireGoal(r, forward.goalId);
      if (typeof forward.skillId === 'string') {
        await assertSkillsLinkable(r, getSettings(), [forward.skillId]);
      }

      // A boolean habit always has a target of 1.
      const kind = (forward.kind as Habit['kind'] | undefined) ?? current.kind;
      const target = normalizeTarget(
        kind,
        (forward.targetValue as number | undefined) ?? current.targetValue,
      );
      if (target !== current.targetValue) {
        forward.targetValue = target;
        inverse.targetValue = current.targetValue;
      } else {
        Reflect.deleteProperty(forward, 'targetValue');
        Reflect.deleteProperty(inverse, 'targetValue');
      }

      if (Object.keys(forward).length === 0) {
        return { current, forward, inverse, statusChanges: [] };
      }
      await r.habits.update(id, forward);
      const statusChanges =
        'kind' in forward || 'targetValue' in forward
          ? await restatusLogs(r, { ...current, ...forward })
          : [];
      return { current, forward, inverse, statusChanges };
    });

    if (Object.keys(outcome.forward).length > 0) {
      bus.emit({ type: 'habit.updated', habitId: id });
      if (options.record !== false) {
        undo.push({
          kind: 'habit_edited',
          params: { title: outcome.current.title },
          undo: () =>
            writeColumns(
              id,
              outcome.inverse,
              outcome.statusChanges.map((c) => ({ id: c.id, status: c.from })),
            ),
          redo: () =>
            writeColumns(
              id,
              outcome.forward,
              outcome.statusChanges.map((c) => ({ id: c.id, status: c.to })),
            ),
        });
      }
    }
    return repos.inTx((r) => requireHabit(r, id));
  }

  async function setArchived(
    id: string,
    archived: boolean,
    options: ActionOptions = {},
  ): Promise<void> {
    const habit = await repos.inTx(async (r) => {
      const current = await requireHabit(r, id);
      if ((current.archivedAt !== null) === archived) return undefined;
      await r.habits.update(id, {
        archivedAt: archived ? clock.now().toISOString() : null,
        active: !archived,
      });
      return current;
    });
    if (!habit) return;
    bus.emit({ type: 'habit.updated', habitId: id });
    if (options.record !== false) {
      undo.push({
        kind: archived ? 'habit_archived' : 'habit_unarchived',
        params: { title: habit.title },
        undo: () => setArchived(id, !archived, { record: false }),
        redo: () => setArchived(id, archived, { record: false }),
      });
    }
  }

  const archiveHabit = (id: string, options?: ActionOptions): Promise<void> =>
    setArchived(id, true, options);
  const unarchiveHabit = (id: string, options?: ActionOptions): Promise<void> =>
    setArchived(id, false, options);

  async function deleteHabit(id: string, options: ActionOptions = {}): Promise<void> {
    const habit = await repos.inTx(async (r) => {
      const found = await r.habits.get(id);
      if (found?.deletedAt !== null) return undefined;
      await r.habits.softDelete(id);
      return found;
    });
    if (!habit) return;
    bus.emit({ type: 'habit.deleted', habitId: id });
    if (options.record !== false) {
      undo.push({
        kind: 'habit_deleted',
        params: { title: habit.title },
        undo: () => restoreHabit(id, { record: false }),
        redo: () => deleteHabit(id, { record: false }),
      });
    }
  }

  async function restoreHabit(id: string, options: ActionOptions = {}): Promise<void> {
    const habit = await repos.inTx(async (r) => {
      const found = await r.habits.get(id);
      if (found === undefined || found.deletedAt === null) return undefined;
      await r.habits.restore(id);
      return found;
    });
    if (!habit) return;
    bus.emit({ type: 'habit.restored', habitId: id });
    if (options.record !== false) {
      undo.push({
        kind: 'habit_restored',
        params: { title: habit.title },
        undo: () => deleteHabit(id, { record: false }),
        redo: () => restoreHabit(id, { record: false }),
      });
    }
  }

  async function applySortOrders(
    orders: readonly { id: string; sortOrder: number }[],
  ): Promise<void> {
    await repos.inTx(async (r) => {
      for (const order of orders) await r.habits.update(order.id, { sortOrder: order.sortOrder });
    });
    bus.emit({ type: 'habits.reordered', habitIds: orders.map((order) => order.id) });
  }

  /** Moves `movedId` to `targetIndex` within `items` (the list as currently displayed). */
  async function reorderHabit(
    items: readonly OrderedItem[],
    movedId: string,
    targetIndex: number,
    options: ActionOptions = {},
  ): Promise<void> {
    const updates = computeReorder(items, movedId, targetIndex);
    if (updates.length === 0) return;
    const previous = updates.map((update) => ({
      id: update.id,
      sortOrder: items.find((item) => item.id === update.id)?.sortOrder ?? update.sortOrder,
    }));
    await applySortOrders(updates);
    if (options.record !== false) {
      const title = (await repos.inTx((r) => r.habits.get(movedId)))?.title ?? '';
      undo.push({
        kind: 'habit_moved',
        params: { title },
        undo: () => applySortOrders(previous),
        redo: () => applySortOrders(updates),
      });
    }
  }

  // ---- Logging ----------------------------------------------------------------------------------

  function guardDate(
    habit: Habit,
    date: LogicalDate,
    today: LogicalDate,
    settings: Settings,
  ): void {
    if (habit.archivedAt !== null) throw new HabitError('archived', 'The habit is archived');
    if (!canLogOn(date, today, settings['habits.backfill_days'])) {
      throw new HabitError('out_of_range', `${date} is outside the logging window`);
    }
    if (date < habit.startDate) throw new HabitError('before_start', 'The habit had not started');
    if (!isScheduledOn(habit, date))
      throw new HabitError('not_scheduled', 'Not a day for this habit');
  }

  const streakOptions = (settings: Settings) => ({
    weekStart: settings['general.week_start'],
    partialKeepsStreak: settings['habits.partial_keeps_streak'],
  });

  async function logsOf(
    r: Pick<TxRepositories, 'habits'>,
    habitId: string,
  ): Promise<Map<LogicalDate, HabitLog>> {
    return (await r.habits.logsByHabit([habitId])).get(habitId) ?? new Map();
  }

  /** Clears the log of a day and takes back what it earned. */
  async function applyClear(
    r: TxRepositories,
    habit: Habit,
    date: LogicalDate,
  ): Promise<LogOutcome> {
    const previous = (await r.habits.getLog(habit.id, date)) ?? null;
    if (previous?.status === 'frozen') {
      throw new HabitError('frozen', 'A frozen day is protected');
    }
    if (!previous) {
      return {
        changed: false,
        habit,
        log: null,
        previous: null,
        xp: 0,
        bonusXp: 0,
        milestone: null,
        xpReverted: 0,
        levelUp: null,
        totalXp: await r.xp.totalProfileXp(),
        skillAward: NO_SKILL_AWARD,
      };
    }
    const xpReverted = await r.xp.revertBySource('habit_log', previous.id);
    await r.habits.deleteLog(previous.id);
    return {
      changed: true,
      habit,
      log: null,
      previous,
      xp: 0,
      bonusXp: 0,
      milestone: null,
      xpReverted,
      levelUp: null,
      totalXp: await r.xp.totalProfileXp(),
      skillAward: NO_SKILL_AWARD,
    };
  }

  async function applyLog(
    r: TxRepositories,
    habit: Habit,
    date: LogicalDate,
    request: LogRequest,
  ): Promise<LogOutcome> {
    const settings = getSettings();
    const today = todayOf();
    guardDate(habit, date, today, settings);

    const previous = (await r.habits.getLog(habit.id, date)) ?? null;
    if (previous?.status === 'frozen') throw new HabitError('frozen', 'A frozen day is protected');

    const note = request.note !== undefined ? request.note : (previous?.note ?? null);
    let value: number;
    let status: HabitLogStatus;
    if (request.skip) {
      value = 0;
      status = 'skipped';
    } else {
      const wanted =
        request.value ??
        (previous && previous.status !== 'skipped' ? previous.value : habit.targetValue);
      value = habit.kind === 'boolean' ? 1 : Math.min(MAX_VALUE, Math.round(wanted * 100) / 100);
      const derived = statusForValue(habit.kind, habit.targetValue, value);
      if (derived === null) return applyClear(r, habit, date);
      status = derived;
    }

    if (previous?.value === value && previous.status === status && previous.note === note) {
      return {
        changed: false,
        habit,
        log: previous,
        previous,
        xp: 0,
        bonusXp: 0,
        milestone: null,
        xpReverted: 0,
        levelUp: null,
        totalXp: await r.xp.totalProfileXp(),
        skillAward: NO_SKILL_AWARD,
      };
    }

    const before: LogMap = await logsOf(r, habit.id);
    // Only the log's own XP is recomputed; a streak bonus stays while the day still counts.
    const xpReverted = previous
      ? await r.xp.revertBySource('habit_log', previous.id, ['habit'])
      : 0;

    let logId: string;
    if (previous) {
      logId = previous.id;
      await r.habits.updateLog(logId, { value, status, note });
    } else {
      logId = await r.habits.insertLog({ habitId: habit.id, date, value, status, note });
      // A day backfilled after it was closed as missed gives its penalty back (hard / custom mode).
      await r.xp.revertBySource(HABIT_PENALTY_SOURCE, habitPenaltySourceId(habit.id, date));
    }
    const log = (await r.habits.getLog(habit.id, date)) ?? null;
    const after: LogMap = await logsOf(r, habit.id);
    const options = streakOptions(settings);
    let bonusReverted = 0;
    if (
      previous &&
      !isPeriodCounted(habit, after, date, options.weekStart, options.partialKeepsStreak)
    ) {
      bonusReverted = await r.xp.revertBySource('habit_log', previous.id, ['streak_bonus']);
    }

    let xp = 0;
    let bonusXp = 0;
    let milestone: number | null = null;
    let levelUp: LevelUp | null = null;
    let totalXp: number;
    let skillAward: SkillAwardResult = NO_SKILL_AWARD;
    // The habit's skill gets its share of everything the log earns.
    const links = habit.skillId ? [{ skillId: habit.skillId, weight: 1 }] : [];

    if (status === 'done' || status === 'partial') {
      const days = await loadActiveDays(r, settings);
      // The global streak that counts for the bonus ends the day BEFORE the log's date.
      const streakDays = streakBefore(days.active, date);
      const breakdown = computeHabitXp(
        {
          kind: habit.kind,
          difficulty: habit.difficulty,
          targetValue: habit.targetValue,
          value,
          streakDays,
        },
        xpRulesFromSettings(settings),
      );
      const main = await awardProfileXp(r, settings, {
        amount: breakdown.amount,
        reason: 'habit',
        sourceType: 'habit_log',
        sourceId: logId,
        logicalDate: today,
        meta: { ...breakdown, habitId: habit.id, habitDate: date },
      });
      xp = main.amount;
      totalXp = main.totalXp;
      levelUp = main.levelUp;
      skillAward = await awardSkillShares(r, settings, {
        amount: main.amount,
        reason: 'habit',
        sourceType: 'habit_log',
        sourceId: logId,
        logicalDate: today,
        links,
        meta: { habitId: habit.id, habitDate: date },
      });

      if (completesPeriod(habit, before, after, date, options)) {
        const run = computeHabitStreak(habit, after, { ...options, today: date }).current;
        const reward = streakMilestoneXp(run);
        if (reward !== null) {
          const bonus = await awardProfileXp(r, settings, {
            amount: reward,
            reason: 'streak_bonus',
            sourceType: 'habit_log',
            sourceId: logId,
            logicalDate: today,
            meta: {
              habitId: habit.id,
              habitDate: date,
              streak: run,
              unit: habit.schedule.type === 'times_per_week' ? 'weeks' : 'days',
            },
          });
          bonusXp = bonus.amount;
          milestone = run;
          xp += bonus.amount;
          totalXp = bonus.totalXp;
          levelUp = mergeLevelUps(levelUp, bonus.levelUp);
          skillAward = mergeSkillAwards(
            skillAward,
            await awardSkillShares(r, settings, {
              amount: bonus.amount,
              reason: 'streak_bonus',
              sourceType: 'habit_log',
              sourceId: logId,
              logicalDate: today,
              links,
              meta: { habitId: habit.id, habitDate: date, streak: run },
            }),
          );
        }
      }

      if (status === 'done') {
        // Keep the cached best streak up to date (it is only ever raised).
        const streak = computeStreak((await loadActiveDays(r, settings)).active, today);
        const profile = await r.profile.get();
        if (streak.best > profile.bestStreak) await r.profile.update({ bestStreak: streak.best });
      }
    } else {
      totalXp = await r.xp.totalProfileXp();
    }

    return {
      changed: true,
      habit,
      log,
      previous,
      xp,
      bonusXp,
      milestone,
      xpReverted: xpReverted + bonusReverted,
      levelUp,
      totalXp,
      skillAward,
    };
  }

  function mergeLevelUps(first: LevelUp | null, second: LevelUp | null): LevelUp | null {
    if (!first) return second;
    if (!second) return first;
    return { from: first.from, to: second.to, levels: [...first.levels, ...second.levels] };
  }

  function announce(outcome: LogOutcome, date: LogicalDate): void {
    const { habit } = outcome;
    const today = todayOf();
    if (outcome.xpReverted !== 0 && outcome.previous) {
      announceRevert(
        bus,
        { xpReverted: outcome.xpReverted, totalXp: outcome.totalXp - outcome.xp },
        outcome.previous.id,
      );
    }
    if (
      outcome.log &&
      (outcome.log.status === 'done' ||
        outcome.log.status === 'partial' ||
        outcome.log.status === 'skipped')
    ) {
      bus.emit({
        type: 'habit.logged',
        habitId: habit.id,
        date,
        status: outcome.log.status,
        value: outcome.log.value,
        xp: outcome.xp,
        bonusXp: outcome.bonusXp,
        milestone: outcome.milestone,
      });
      announceAward(
        bus,
        { amount: outcome.xp, totalXp: outcome.totalXp, levelUp: outcome.levelUp },
        { reason: 'habit', sourceId: outcome.log.id, logicalDate: today },
      );
      announceSkillAward(bus, outcome.skillAward, { reason: 'habit', sourceId: outcome.log.id });
    } else if (outcome.changed) {
      bus.emit({
        type: 'habit.log_cleared',
        habitId: habit.id,
        date,
        xpReverted: outcome.xpReverted,
      });
    }
  }

  async function runLog(
    habitId: string,
    date: LogicalDate,
    request: LogRequest | 'clear',
  ): Promise<LogOutcome> {
    const outcome = await repos.inTx(async (r) => {
      const habit = await requireHabit(r, habitId);
      return request === 'clear' ? applyClear(r, habit, date) : applyLog(r, habit, date, request);
    });
    if (outcome.changed) announce(outcome, date);
    return outcome;
  }

  /** The request that puts a day back into the state `previous` describes. */
  function requestFor(previous: HabitLog | null): LogRequest | 'clear' {
    if (!previous) return 'clear';
    if (previous.status === 'skipped') return { skip: true, note: previous.note };
    return { value: previous.value, note: previous.note };
  }

  async function logHabit(
    habitId: string,
    date: LogicalDate,
    request: LogRequest = {},
    options: ActionOptions = {},
  ): Promise<LogOutcome> {
    const outcome = await runLog(habitId, date, request);
    if (outcome.changed && options.record !== false) {
      const wasCleared = outcome.log === null;
      undo.push({
        kind: wasCleared ? 'habit_unlogged' : 'habit_logged',
        params: { title: outcome.habit.title },
        undo: async () => {
          await runLog(habitId, date, requestFor(outcome.previous));
        },
        redo: async () => {
          await runLog(habitId, date, wasCleared ? 'clear' : requestFor(outcome.log));
        },
      });
    }
    return outcome;
  }

  /** Removes the log of a day and takes back what it earned. */
  async function clearLog(
    habitId: string,
    date: LogicalDate,
    options: ActionOptions = {},
  ): Promise<LogOutcome> {
    const outcome = await runLog(habitId, date, 'clear');
    if (outcome.changed && options.record !== false) {
      undo.push({
        kind: 'habit_unlogged',
        params: { title: outcome.habit.title },
        undo: async () => {
          await runLog(habitId, date, requestFor(outcome.previous));
        },
        redo: async () => {
          await runLog(habitId, date, 'clear');
        },
      });
    }
    return outcome;
  }

  /** Checkbox behaviour for any kind: a counted day is cleared, anything else becomes fully done. */
  async function toggleHabit(habitId: string, date: LogicalDate): Promise<LogOutcome> {
    const log = await repos.inTx((r) => r.habits.getLog(habitId, date));
    if (log && (log.status === 'done' || log.status === 'partial')) return clearLog(habitId, date);
    return logHabit(habitId, date);
  }

  /** Stepper behaviour: adds `delta` to the logged amount (clears the day when it reaches 0). */
  async function addToHabit(
    habitId: string,
    date: LogicalDate,
    delta: number,
  ): Promise<LogOutcome> {
    const log = await repos.inTx((r) => r.habits.getLog(habitId, date));
    const current = log && log.status !== 'skipped' && log.status !== 'frozen' ? log.value : 0;
    const next = Math.max(0, Math.round((current + delta) * 100) / 100);
    if (next <= 0) return clearLog(habitId, date);
    return logHabit(habitId, date, { value: next });
  }

  /** Saves the note of an existing log. */
  async function setLogNote(
    habitId: string,
    date: LogicalDate,
    note: string | null,
    options: ActionOptions = {},
  ): Promise<void> {
    const trimmed = note === null || note.trim() === '' ? null : note;
    const before = await repos.inTx(async (r) => {
      const log = await r.habits.getLog(habitId, date);
      if (!log || log.note === trimmed) return undefined;
      await r.habits.updateLog(log.id, { note: trimmed });
      return { log, habit: await requireHabit(r, habitId) };
    });
    if (!before) return;
    bus.emit({ type: 'habit.updated', habitId });
    if (options.record !== false) {
      undo.push({
        kind: 'habit_note',
        params: { title: before.habit.title },
        undo: () => setLogNote(habitId, date, before.log.note, { record: false }),
        redo: () => setLogNote(habitId, date, trimmed, { record: false }),
      });
    }
  }

  return {
    todayOf,
    createHabit,
    updateHabit,
    archiveHabit,
    unarchiveHabit,
    deleteHabit,
    restoreHabit,
    reorderHabit,
    logHabit,
    clearLog,
    toggleHabit,
    addToHabit,
    setLogNote,
  };
}

export type HabitService = ReturnType<typeof createHabitService>;
