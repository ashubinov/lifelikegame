/**
 * The achievement engine and service bound to the real app (live database, system clock, settings
 * store, shared bus and undo stack). Components call `achievementActions`; every call is
 * error-safe (a failure becomes a toast).
 */
import { getRepos } from '@/db/instance';
import type { Criteria } from '@/domain/achievements/dsl';
import { createAchievementEngine, type AchievementEngine } from '@/services/achievements';
import { bus } from '@/services/bus';
import { systemClock, systemTimeZone } from '@/services/clock';
import { undoStack } from '@/services/undoStack';
import { useSettingsStore } from '../settings/store';
import { reportActionError } from '../tasks/errors';
import {
  createAchievementService,
  type AchievementFields,
  type AchievementService,
} from './service';
import { logger } from '@/services/logger';

let engine: AchievementEngine | undefined;
let service: AchievementService | undefined;

const getSettings = () => useSettingsStore.getState().settings;

export function getAchievementEngine(): AchievementEngine {
  engine ??= createAchievementEngine({
    repos: getRepos(),
    clock: systemClock,
    getSettings,
    timeZone: systemTimeZone(),
    bus,
    onError: (error) => {
      logger.error('achievement evaluation failed', error);
    },
  });
  return engine;
}

export function getAchievementService(): AchievementService {
  service ??= createAchievementService({
    repos: getRepos(),
    clock: systemClock,
    getSettings,
    timeZone: systemTimeZone(),
    bus,
    undo: undoStack,
    engine: getAchievementEngine(),
  });
  return service;
}

/** Test seam. */
export function resetAchievementServices(): void {
  engine = undefined;
  service = undefined;
}

async function safely<T>(action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    reportActionError(error);
    return undefined;
  }
}

export const achievementActions = {
  create: (fields: AchievementFields, criteria: Criteria) =>
    safely(() => getAchievementService().createAchievement(fields, criteria)),
  update: (id: string, fields: Partial<AchievementFields>, criteria?: Criteria) =>
    safely(() => getAchievementService().updateAchievement(id, fields, criteria)),
  remove: (id: string) => safely(() => getAchievementService().deleteAchievement(id)),
  toggleShowcase: (id: string) => safely(() => getAchievementService().toggleShowcase(id)),
  markAchieved: (id: string) => safely(() => getAchievementService().markAchieved(id)),
  preview: (criteria: Criteria) => getAchievementService().previewCriteria(criteria),
};
