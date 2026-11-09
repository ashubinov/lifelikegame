/**
 * The achievement engine (docs/features/achievements.md "Evaluation engine").
 *
 * - Subscribes to the bus. Each metric declares which events can change it, so an event
 *   re-evaluates only the achievements whose criteria reference an affected metric. Events are
 *   debounced (300 ms) into one pass.
 * - Unlocking is permanent: it never reverts when a task is un-checked, and the XP stays.
 * - On unlock: `unlocked_at`, the XP reward (reason `achievement`), the reward cosmetic, then the
 *   `achievement.unlocked` event for the toast.
 * - `start()` seeds the built-ins, opens the level-based cosmetics and runs one full pass, so rules
 *   created while data already existed are caught.
 */
import type { Repositories } from '@/db/instance';
import { BUILTIN_ACHIEVEMENTS, builtinAchievementId } from '@/domain/achievements/builtin';
import {
  ALL_TRIGGER_EVENTS,
  collectRequirements,
  evaluate,
  requirementKey,
  triggersOf,
} from '@/domain/achievements/evaluate';
import { achievementXp, type Achievement } from '@/domain/achievements/types';
import { cosmeticsAtLevel } from '@/domain/cosmetics/catalog';
import { getLevelInfo } from '@/domain/gamification/levels';
import type { Settings } from '@/domain/settings/schema';
import { getLogicalDate, type Clock } from '@/domain/time';
import { announceAward, awardProfileXp } from '@/features/gamification/award';
import { levelCurveFromSettings } from '@/features/gamification/rules';
import { measureRequirements } from '@/features/achievements/measure';
import type { DomainEventMap, EventBus } from './bus';

export const ACHIEVEMENT_DEBOUNCE_MS = 300;
/** A pass may unlock achievements whose XP unlocks others; stop after this many rounds. */
const MAX_ROUNDS = 5;

export interface AchievementEngineDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
  debounceMs?: number;
  onError?: (error: unknown) => void;
}

export interface EvaluationReport {
  /** Ids of the achievements that were evaluated (the ones the event could have affected). */
  evaluated: string[];
  /** Ids unlocked by the pass. */
  unlocked: string[];
}

export interface AchievementEngine {
  /** Seeds built-ins, syncs cosmetics, runs a full pass and subscribes to the bus. */
  start(): Promise<() => void>;
  /** Evaluates the achievements the given event types can affect (no debounce). */
  evaluateFor(eventTypes: Iterable<string>): Promise<EvaluationReport>;
  /** Evaluates every locked achievement, repeating while unlocks cascade. */
  evaluateAll(): Promise<EvaluationReport>;
  /** Runs any debounced pass now and waits for everything queued. */
  flush(): Promise<void>;
  /** "Mark achieved" for a manual achievement. Returns `false` when it was not possible. */
  markAchieved(id: string): Promise<boolean>;
  /** Inserts missing built-ins and refreshes the definitions of existing ones. */
  seedBuiltins(): Promise<void>;
  /** Opens every level-based cosmetic the player's level has reached. */
  syncLevelCosmetics(options?: { silent?: boolean }): Promise<string[]>;
}

export function createAchievementEngine(deps: AchievementEngineDeps): AchievementEngine {
  const { repos, clock, getSettings, timeZone, bus } = deps;
  const debounceMs = deps.debounceMs ?? ACHIEVEMENT_DEBOUNCE_MS;
  const onError =
    deps.onError ??
    ((error: unknown) => {
      console.error('[achievements]', error);
    });

  // Passes never overlap: each waits for the previous one.
  let chain: Promise<unknown> = Promise.resolve();
  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = chain.then(job);
    chain = run.catch(() => undefined);
    return run;
  }

  const pendingEvents = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function today(): string {
    return getLogicalDate(clock.now(), getSettings()['general.day_start_hour'], timeZone);
  }

  async function unlock(achievement: Achievement): Promise<boolean> {
    const settings = getSettings();
    const logicalDate = today();
    const outcome = await repos.inTx(async (r) => {
      const fresh = await r.achievements.get(achievement.id);
      if (fresh?.deletedAt !== null) return null;
      if (!(await r.achievements.markUnlocked(fresh.id))) return null;
      const xp = achievementXp(fresh, settings['xp.achievement_by_rarity']);
      const award = await awardProfileXp(r, settings, {
        amount: xp,
        reason: 'achievement',
        sourceType: 'achievement',
        sourceId: fresh.id,
        logicalDate,
        meta: { key: fresh.key, rarity: fresh.rarity },
      });
      const cosmeticIds: string[] = [];
      if (fresh.rewardCosmeticId) {
        cosmeticIds.push(...(await r.cosmetics.unlock([fresh.rewardCosmeticId])));
      }
      return { fresh, award, cosmeticIds };
    });
    if (!outcome) return false;

    announceAward(bus, outcome.award, {
      reason: 'achievement',
      sourceId: outcome.fresh.id,
      logicalDate,
    });
    if (outcome.cosmeticIds.length > 0) {
      bus.emit({ type: 'cosmetics.unlocked', cosmeticIds: outcome.cosmeticIds });
    }
    bus.emit({
      type: 'achievement.unlocked',
      achievementId: outcome.fresh.id,
      key: outcome.fresh.key,
      rarity: outcome.fresh.rarity,
      xp: outcome.award.amount,
      cosmeticIds: outcome.cosmeticIds,
    });
    return true;
  }

  /** One measuring pass over `candidates`. */
  async function evaluateCandidates(candidates: Achievement[]): Promise<EvaluationReport> {
    const report: EvaluationReport = { evaluated: [], unlocked: [] };
    const auto = candidates.filter((a) => a.criteria.type !== 'manual');
    if (auto.length === 0) return report;

    const seen = new Set<string>();
    const requirements = auto
      .flatMap((a) => collectRequirements(a.criteria))
      .filter((requirement) => {
        const key = requirementKey(requirement);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    const measurements = await measureRequirements(
      { repos, settings: getSettings(), timeZone, today: today() },
      requirements,
    );

    let progressChanged = false;
    for (const achievement of auto) {
      report.evaluated.push(achievement.id);
      const result = evaluate(achievement.criteria, measurements);
      const current = result.current === null ? null : Math.round(result.current * 100) / 100;
      const target = result.target;
      if (achievement.progressCurrent !== current || achievement.progressTarget !== target) {
        await repos.achievements.setProgress(achievement.id, current, target);
        progressChanged = true;
      }
      if (result.met && (await unlock(achievement))) report.unlocked.push(achievement.id);
    }
    if (progressChanged && report.unlocked.length === 0) bus.emit({ type: 'achievements.changed' });
    return report;
  }

  function evaluateFor(eventTypes: Iterable<string>): Promise<EvaluationReport> {
    const types = new Set(eventTypes);
    return enqueue(async () => {
      const locked = await repos.achievements.listLocked();
      const affected = locked.filter((a) => {
        if (a.criteria.type === 'manual') return false;
        for (const event of triggersOf(a.criteria)) if (types.has(event)) return true;
        return false;
      });
      return evaluateCandidates(affected);
    });
  }

  function evaluateAll(): Promise<EvaluationReport> {
    return enqueue(async () => {
      const total: EvaluationReport = { evaluated: [], unlocked: [] };
      for (let round = 0; round < MAX_ROUNDS; round += 1) {
        const report = await evaluateCandidates(await repos.achievements.listLocked());
        total.evaluated.push(...report.evaluated);
        total.unlocked.push(...report.unlocked);
        if (report.unlocked.length === 0) break;
      }
      return total;
    });
  }

  async function seedBuiltins(): Promise<void> {
    for (const def of BUILTIN_ACHIEVEMENTS) {
      const existing = await repos.achievements.getByKey(def.key);
      const definition = {
        title: `ach.${def.key}.title`,
        description: `ach.${def.key}.description`,
        icon: def.icon,
        rarity: def.rarity,
        category: def.category,
        criteria: def.criteria,
        hidden: def.hidden ?? false,
        rewardCosmeticId: def.rewardCosmetic ?? null,
      };
      if (!existing) {
        await repos.achievements.insert({
          id: builtinAchievementId(def.key),
          key: def.key,
          xpReward: 0,
          source: 'builtin',
          ...definition,
        });
        continue;
      }
      const same =
        existing.icon === definition.icon &&
        existing.rarity === definition.rarity &&
        existing.category === definition.category &&
        existing.hidden === definition.hidden &&
        existing.rewardCosmeticId === definition.rewardCosmeticId &&
        JSON.stringify(existing.criteria) === JSON.stringify(definition.criteria);
      if (!same) await repos.achievements.update(existing.id, definition);
    }
  }

  async function syncLevelCosmetics(options: { silent?: boolean } = {}): Promise<string[]> {
    const settings = getSettings();
    const total = await repos.xp.totalProfileXp();
    const highest = await repos.xp.highestLevelReached();
    const { level } = getLevelInfo(total, {
      curve: levelCurveFromSettings(settings),
      highestLevelEver: highest,
      allowDelevel: settings['gamification.allow_delevel'],
    });
    const opened = await repos.cosmetics.unlock(cosmeticsAtLevel(level).map((c) => c.id));
    if (opened.length > 0 && !options.silent) {
      bus.emit({ type: 'cosmetics.unlocked', cosmeticIds: opened });
    }
    return opened;
  }

  function schedule(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void flush().catch(onError);
    }, debounceMs);
  }

  function flush(): Promise<void> {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    const types = [...pendingEvents];
    pendingEvents.clear();
    const run = types.length > 0 ? evaluateFor(types).then(() => undefined) : Promise.resolve();
    return run.then(() => chain.then(() => undefined));
  }

  async function markAchieved(id: string): Promise<boolean> {
    return enqueue(async () => {
      const achievement = await repos.achievements.get(id);
      if (achievement?.criteria.type !== 'manual' || achievement.unlockedAt !== null) return false;
      return unlock(achievement);
    });
  }

  return {
    async start() {
      await seedBuiltins();
      await syncLevelCosmetics({ silent: true });
      await evaluateAll();
      const off = bus.onAny((event) => {
        if (event.type === 'level.up') {
          void enqueue(() => syncLevelCosmetics()).catch(onError);
        }
        if (!ALL_TRIGGER_EVENTS.has(event.type)) return;
        pendingEvents.add(event.type);
        schedule();
      });
      return () => {
        off();
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
      };
    },
    evaluateFor,
    evaluateAll,
    flush,
    markAchieved,
    seedBuiltins,
    syncLevelCosmetics,
  };
}
