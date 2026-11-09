/**
 * Writing profile XP and announcing it. Tasks do this inline (their XP carries a breakdown);
 * goals and milestones share this helper: one ledger event, the level-up check and the bus events,
 * so every source of XP stays consistent with docs/04-gamification.md §2.
 */
import type { TxRepositories } from '@/db/instance';
import { cosmeticsUnlockedByLevels } from '@/domain/cosmetics/catalog';
import { detectLevelUp, type LevelUp } from '@/domain/gamification/levels';
import type { XpReason } from '@/domain/gamification/events';
import type { Settings } from '@/domain/settings/schema';
import type { LogicalDate } from '@/domain/time';
import type { DomainEventMap, EventBus } from '@/services/bus';
import { levelCurveFromSettings } from './rules';

export interface AwardInput {
  amount: number;
  reason: XpReason;
  sourceType: string;
  sourceId: string;
  logicalDate: LogicalDate;
  meta?: Record<string, unknown>;
}

export interface AwardResult {
  amount: number;
  totalXp: number;
  levelUp: LevelUp | null;
}

/**
 * Appends one profile XP event (nothing when the amount is 0) and records any level reached.
 * Runs inside the caller's transaction; announce the result with `announceAward` afterwards.
 */
export async function awardProfileXp(
  r: Pick<TxRepositories, 'xp'>,
  settings: Settings,
  input: AwardInput,
): Promise<AwardResult> {
  const totalBefore = await r.xp.totalProfileXp();
  const amount = Math.max(0, Math.round(input.amount));
  if (amount > 0) {
    await r.xp.insert({
      amount,
      reason: input.reason,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      logicalDate: input.logicalDate,
      meta: input.meta ?? null,
    });
  }
  const totalXp = totalBefore + amount;
  const levelUp = detectLevelUp(totalBefore, totalXp, {
    curve: levelCurveFromSettings(settings),
    highestLevelEver: await r.xp.highestLevelReached(),
    allowDelevel: settings['gamification.allow_delevel'],
  });
  if (levelUp) for (const level of levelUp.levels) await r.xp.recordLevelUp(level, totalXp);
  return { amount, totalXp, levelUp };
}

/** Emits `xp.gained` and `level.up` for an award, after its transaction has committed. */
export function announceAward(
  bus: EventBus<DomainEventMap>,
  result: AwardResult,
  info: { reason: XpReason; sourceId: string; logicalDate: LogicalDate },
): void {
  if (result.amount > 0) {
    bus.emit({
      type: 'xp.gained',
      amount: result.amount,
      reason: info.reason,
      sourceId: info.sourceId,
      taskId: null,
      totalXp: result.totalXp,
      logicalDate: info.logicalDate,
    });
  }
  if (result.levelUp) {
    bus.emit({
      type: 'level.up',
      from: result.levelUp.from,
      to: result.levelUp.to,
      totalXp: result.totalXp,
      cosmeticIds: cosmeticsUnlockedByLevels(result.levelUp.from, result.levelUp.to).map(
        (cosmetic) => cosmetic.id,
      ),
    });
  }
}

/** Reverts every live XP event of a source and announces it. Returns the profile XP taken back. */
export async function revertSourceXp(
  r: Pick<TxRepositories, 'xp'>,
  sourceType: string,
  sourceId: string,
): Promise<{ xpReverted: number; totalXp: number }> {
  const xpReverted = await r.xp.revertBySource(sourceType, sourceId);
  return { xpReverted, totalXp: await r.xp.totalProfileXp() };
}

export function announceRevert(
  bus: EventBus<DomainEventMap>,
  result: { xpReverted: number; totalXp: number },
  sourceId: string,
): void {
  if (result.xpReverted === 0) return;
  bus.emit({
    type: 'xp.reverted',
    amount: result.xpReverted,
    sourceId,
    totalXp: result.totalXp,
  });
}
