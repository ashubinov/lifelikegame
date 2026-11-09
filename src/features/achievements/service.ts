/**
 * Achievement actions (docs/features/achievements.md): create / edit / delete user-made
 * achievements, pin them to the profile showcase, mark manual ones as achieved and preview the
 * live progress of a rule in the editor. Built-ins cannot be edited or deleted.
 */
import type { Repositories } from '@/db/instance';
import { criteriaSchema, type Criteria } from '@/domain/achievements/dsl';
import { collectRequirements, evaluate, type EvalResult } from '@/domain/achievements/evaluate';
import {
  newAchievementSchema,
  type Achievement,
  type NewAchievementFields,
} from '@/domain/achievements/types';
import { MAX_SHOWCASE_ACHIEVEMENTS } from '@/domain/profile';
import type { Settings } from '@/domain/settings/schema';
import { getLogicalDate, type Clock } from '@/domain/time';
import type { AchievementEngine } from '@/services/achievements';
import type { DomainEventMap, EventBus } from '@/services/bus';
import type { UndoStack } from '@/services/undo';
import { measureRequirements } from './measure';

export type AchievementErrorCode =
  'not_found' | 'builtin_locked' | 'showcase_full' | 'not_unlocked' | 'not_manual';

export class AchievementError extends Error {
  constructor(
    readonly code: AchievementErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AchievementError';
  }
}

export interface AchievementServiceDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
  undo: UndoStack;
  /** Evaluates after a rule is created or edited, so it can unlock at once. */
  engine?: Pick<AchievementEngine, 'evaluateAll' | 'markAchieved'>;
}

export interface ActionOptions {
  record?: boolean;
}

export type AchievementFields = NewAchievementFields;

export function createAchievementService(deps: AchievementServiceDeps) {
  const { repos, clock, getSettings, timeZone, bus, undo, engine } = deps;

  const changed = (): void => {
    bus.emit({ type: 'achievements.changed' });
  };

  async function require(id: string): Promise<Achievement> {
    const achievement = await repos.achievements.get(id);
    if (achievement?.deletedAt === null) return achievement;
    throw new AchievementError('not_found', `Achievement ${id} not found`);
  }

  async function requireEditable(id: string): Promise<Achievement> {
    const achievement = await require(id);
    if (achievement.source === 'builtin') {
      throw new AchievementError('builtin_locked', 'Built-in achievements cannot be changed');
    }
    return achievement;
  }

  async function createAchievement(
    fields: AchievementFields,
    criteria: Criteria,
    options: ActionOptions = {},
  ): Promise<Achievement> {
    const parsed = newAchievementSchema.parse(fields);
    const valid = criteriaSchema.parse(criteria);
    const id = await repos.achievements.insert({
      key: null,
      title: parsed.title,
      description: parsed.description,
      icon: parsed.icon,
      rarity: parsed.rarity,
      category: parsed.category,
      criteria: valid,
      hidden: parsed.hidden,
      xpReward: parsed.xpReward,
      rewardCosmeticId: null,
      goalId: parsed.goalId,
      skillId: parsed.skillId,
      treeId: parsed.treeId,
      source: 'user',
    });
    const created = await require(id);
    changed();
    if (options.record !== false) {
      undo.push({
        kind: 'achievement_created',
        params: { title: created.title },
        undo: () => removeInternal(id),
        redo: () => restoreInternal(id),
      });
    }
    await engine?.evaluateAll();
    return created;
  }

  async function updateAchievement(
    id: string,
    fields: Partial<AchievementFields>,
    criteria?: Criteria,
    options: ActionOptions = {},
  ): Promise<Achievement> {
    const before = await requireEditable(id);
    const parsed = newAchievementSchema.partial().parse(fields);
    const patch = {
      ...parsed,
      ...(criteria ? { criteria: criteriaSchema.parse(criteria) } : {}),
    };
    // Unlocking is permanent: changing the rule of an unlocked achievement is cosmetic only.
    await repos.achievements.update(id, patch);
    const after = await require(id);
    changed();
    if (options.record !== false) {
      undo.push({
        kind: 'achievement_edited',
        params: { title: after.title },
        undo: async () => {
          await repos.achievements.update(id, {
            title: before.title,
            description: before.description,
            icon: before.icon,
            rarity: before.rarity,
            category: before.category,
            hidden: before.hidden,
            xpReward: before.xpReward,
            goalId: before.goalId,
            skillId: before.skillId,
            treeId: before.treeId,
            criteria: before.criteria,
          });
          changed();
        },
        redo: async () => {
          await repos.achievements.update(id, patch);
          changed();
        },
      });
    }
    await engine?.evaluateAll();
    return after;
  }

  async function removeInternal(id: string): Promise<void> {
    await repos.inTx(async (r) => {
      await r.achievements.softDelete(id);
      const profile = await r.profile.get();
      if (profile.showcaseAchievementIds.includes(id)) {
        await r.profile.update({
          showcaseAchievementIds: profile.showcaseAchievementIds.filter((item) => item !== id),
        });
      }
    });
    changed();
    bus.emit({ type: 'profile.changed' });
  }

  async function restoreInternal(id: string): Promise<void> {
    await repos.achievements.restore(id);
    changed();
  }

  async function deleteAchievement(id: string, options: ActionOptions = {}): Promise<void> {
    const achievement = await requireEditable(id);
    await removeInternal(id);
    if (options.record !== false) {
      undo.push({
        kind: 'achievement_deleted',
        params: { title: achievement.title },
        undo: () => restoreInternal(id),
        redo: () => removeInternal(id),
      });
    }
  }

  /** Pins or unpins an unlocked achievement on the profile showcase (max 6). */
  async function toggleShowcase(id: string): Promise<boolean> {
    const achievement = await require(id);
    const profile = await repos.profile.get();
    const pinned = profile.showcaseAchievementIds;
    if (pinned.includes(id)) {
      await repos.profile.update({ showcaseAchievementIds: pinned.filter((item) => item !== id) });
      bus.emit({ type: 'profile.changed' });
      return false;
    }
    if (achievement.unlockedAt === null) {
      throw new AchievementError('not_unlocked', 'Only unlocked achievements can be pinned');
    }
    if (pinned.length >= MAX_SHOWCASE_ACHIEVEMENTS) {
      throw new AchievementError('showcase_full', 'The showcase holds at most 6 achievements');
    }
    await repos.profile.update({ showcaseAchievementIds: [...pinned, id] });
    bus.emit({ type: 'profile.changed' });
    return true;
  }

  /** "Mark achieved" for a manual achievement. */
  async function markAchieved(id: string): Promise<void> {
    const achievement = await require(id);
    if (achievement.criteria.type !== 'manual' || achievement.unlockedAt !== null) {
      throw new AchievementError('not_manual', 'Only locked manual achievements can be marked');
    }
    if (!engine) throw new Error('markAchieved needs the achievement engine');
    await engine.markAchieved(id);
  }

  /** Live progress of a rule (the editor's preview). Nothing is stored. */
  async function previewCriteria(criteria: Criteria): Promise<EvalResult> {
    const valid = criteriaSchema.parse(criteria);
    const settings = getSettings();
    const today = getLogicalDate(clock.now(), settings['general.day_start_hour'], timeZone);
    const measurements = await measureRequirements(
      { repos, settings, timeZone, today },
      collectRequirements(valid),
    );
    return evaluate(valid, measurements);
  }

  return {
    createAchievement,
    updateAchievement,
    deleteAchievement,
    toggleShowcase,
    markAchieved,
    previewCriteria,
  };
}

export type AchievementService = ReturnType<typeof createAchievementService>;
