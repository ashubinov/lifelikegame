import { createRepositories, type Repositories } from '@/db/instance';
import { createAchievementService, type AchievementService } from '@/features/achievements/service';
import { createAreaService, type AreaService } from '@/features/goals/areaService';
import { createGoalService, type GoalService } from '@/features/goals/service';
import { createHabitService, type HabitService } from '@/features/habits/service';
import {
  createRecurrenceService,
  type RecurrenceService,
} from '@/features/tasks/recurrenceService';
import { createProfileService, type ProfileService } from '@/features/profile/service';
import { createSkillService, type SkillService } from '@/features/skills/service';
import { createTaskService, type TaskService } from '@/features/tasks/service';
import { defaultSettings, type Settings } from '@/domain/settings/schema';
import {
  createEventBus,
  type DomainEvent,
  type DomainEventMap,
  type EventBus,
} from '@/services/bus';
import { createAchievementEngine, type AchievementEngine } from '@/services/achievements';
import { createDayRollover, type DayRollover } from '@/services/dayRollover';
import { createUndoStack, type UndoStack } from '@/services/undo';
import { FakeClock } from './FakeClock';
import { createTestDb, type TestDb } from './sqlite';

export interface Harness {
  t: TestDb;
  clock: FakeClock;
  repos: Repositories;
  bus: EventBus<DomainEventMap>;
  undo: UndoStack;
  service: TaskService;
  goals: GoalService;
  areas: AreaService;
  habits: HabitService;
  skills: SkillService;
  recurrence: RecurrenceService;
  rollover: DayRollover;
  /** The achievement engine; not started — call `achievements.start()` to subscribe it. */
  achievements: AchievementEngine;
  achievementService: AchievementService;
  profile: ProfileService;
  settings: Settings;
  /** Every event emitted so far, in order. */
  events: DomainEvent[];
  eventsOf<K extends DomainEvent['type']>(type: K): Extract<DomainEvent, { type: K }>[];
  /** Changes settings in place (the service reads them on every call). */
  configure(patch: Partial<Settings>): void;
}

/**
 * A complete task stack over an in-memory SQLite database with a fake clock
 * (docs/testing.md layer 3). UTC time zone, day start at 04:00 unless configured.
 */
export function createHarness(
  start = '2026-11-07T12:00:00.000Z',
  overrides: Partial<Settings> = {},
  dbOptions: Parameters<typeof createTestDb>[0] = {},
): Harness {
  const t = createTestDb(dbOptions);
  const clock = new FakeClock(start);
  const bus = createEventBus<DomainEventMap>();
  const events: DomainEvent[] = [];
  bus.onAny((event) => events.push(event));
  const undo = createUndoStack(bus);
  const repos = createRepositories(t.db, clock);
  // The profile row is created by the migration with the real wall-clock time; pin it to the
  // fake clock so "the first day of the installation" is deterministic.
  t.raw
    .prepare("UPDATE profile SET created_at = ?, updated_at = ? WHERE id = 'me'")
    .run(clock.now().toISOString(), clock.now().toISOString());
  const settings: Settings = { ...defaultSettings(), ...overrides };
  const service = createTaskService({
    repos,
    clock,
    getSettings: () => settings,
    timeZone: 'UTC',
    bus,
    undo,
  });
  const goals = createGoalService({
    repos,
    clock,
    getSettings: () => settings,
    timeZone: 'UTC',
    bus,
    undo,
  });
  const areas = createAreaService({ repos, bus, undo });
  const serviceDeps = { repos, clock, getSettings: () => settings, timeZone: 'UTC', bus, undo };
  const habits = createHabitService(serviceDeps);
  const skills = createSkillService(serviceDeps);
  const recurrence = createRecurrenceService(serviceDeps);
  const rollover = createDayRollover({
    repos,
    clock,
    getSettings: () => settings,
    timeZone: 'UTC',
    bus,
  });
  const achievements = createAchievementEngine({
    repos,
    clock,
    getSettings: () => settings,
    timeZone: 'UTC',
    bus,
    debounceMs: 0,
    onError: (error) => {
      throw error instanceof Error ? error : new Error(String(error));
    },
  });
  const achievementService = createAchievementService({ ...serviceDeps, engine: achievements });
  const profile = createProfileService({
    repos,
    clock,
    getSettings: () => settings,
    timeZone: 'UTC',
    bus,
  });
  return {
    t,
    clock,
    repos,
    bus,
    undo,
    service,
    goals,
    areas,
    habits,
    skills,
    recurrence,
    rollover,
    achievements,
    achievementService,
    profile,
    settings,
    events,
    eventsOf: (type) => events.filter((event) => event.type === type) as never,
    configure: (patch) => {
      Object.assign(settings, patch);
    },
  };
}
