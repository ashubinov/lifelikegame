/**
 * Skill XP shares (docs/04-gamification.md §1.2): when a task, habit log or other source earns XP
 * `X`, each linked skill `s` gets `round(X × w_s / Σw)` — in addition to the profile XP, as a
 * separate pool (`counts_for_profile = 0`). The shares carry the source's `source_type` /
 * `source_id`, so reverting the source takes them back with everything else.
 */
import type { TxRepositories } from '@/db/instance';
import type { XpReason } from '@/domain/gamification/events';
import { splitSkillShares, type SkillShare } from '@/domain/gamification/xp';
import type { Settings } from '@/domain/settings/schema';
import { diffSkillStatuses, hasChanges, type SkillChanges } from '@/domain/skills/changes';
import { computeSkillStatuses } from '@/domain/skills/state';
import type { SkillLink } from '@/domain/skills/types';
import type { LogicalDate } from '@/domain/time';
import type { DomainEventMap, EventBus } from '@/services/bus';
import { loadSkillGraph } from '../skills/load';
import { skillCurveFromSettings } from './rules';

export interface SkillAwardInput {
  /** The XP the source earned for the profile; the skills' shares are derived from it. */
  amount: number;
  reason: XpReason;
  sourceType: string;
  sourceId: string;
  logicalDate: LogicalDate;
  links: readonly SkillLink[];
  meta?: Record<string, unknown>;
}

export interface SkillAwardResult {
  shares: SkillShare[];
  changes: SkillChanges;
}

export const NO_SKILL_AWARD: SkillAwardResult = {
  shares: [],
  changes: { levelUps: [], mastered: [], unlocked: [] },
};

/**
 * Writes one ledger event per linked skill (shares that round to 0 are skipped) and reports which
 * skills levelled up, were mastered or unlocked. Runs inside the caller's transaction.
 */
export async function awardSkillShares(
  r: Pick<TxRepositories, 'skills' | 'xp'>,
  settings: Settings,
  input: SkillAwardInput,
): Promise<SkillAwardResult> {
  if (input.links.length === 0 || input.amount <= 0) return NO_SKILL_AWARD;
  const shares = splitSkillShares(
    input.amount,
    input.links.map((link) => ({ skillId: link.skillId, weight: link.weight })),
  ).filter((share) => share.amount > 0);
  if (shares.length === 0) return NO_SKILL_AWARD;

  const curve = skillCurveFromSettings(settings);
  const graph = await loadSkillGraph(r, curve);
  const known = new Set(graph.skills.map((skill) => skill.id));
  const live = shares.filter((share) => known.has(share.skillId));
  if (live.length === 0) return NO_SKILL_AWARD;

  const xp = new Map(graph.xp);
  for (const share of live) {
    await r.xp.insert({
      amount: share.amount,
      reason: input.reason,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      skillId: share.skillId,
      countsForProfile: false,
      logicalDate: input.logicalDate,
      meta: { ...input.meta, share: input.amount },
    });
    xp.set(share.skillId, (xp.get(share.skillId) ?? 0) + share.amount);
  }
  const after = computeSkillStatuses(graph.skills, graph.edges, xp, curve);
  return { shares: live, changes: diffSkillStatuses(graph.statuses, after) };
}

/** Merges two results (e.g. a habit's XP and its streak bonus). */
export function mergeSkillAwards(a: SkillAwardResult, b: SkillAwardResult): SkillAwardResult {
  if (a.shares.length === 0) return b;
  if (b.shares.length === 0) return a;
  const levelUps = new Map(a.changes.levelUps.map((up) => [up.skillId, up]));
  for (const up of b.changes.levelUps) {
    const first = levelUps.get(up.skillId);
    levelUps.set(up.skillId, first ? { skillId: up.skillId, from: first.from, to: up.to } : up);
  }
  return {
    shares: [...a.shares, ...b.shares],
    changes: {
      levelUps: [...levelUps.values()],
      mastered: [...new Set([...a.changes.mastered, ...b.changes.mastered])],
      unlocked: [...new Set([...a.changes.unlocked, ...b.changes.unlocked])],
    },
  };
}

/** Emits the skill events of an award, after its transaction has committed. */
export function announceSkillAward(
  bus: EventBus<DomainEventMap>,
  result: SkillAwardResult,
  info: { reason: XpReason; sourceId: string },
): void {
  for (const share of result.shares) {
    bus.emit({
      type: 'skill.xp_gained',
      skillId: share.skillId,
      amount: share.amount,
      reason: info.reason,
      sourceId: info.sourceId,
    });
  }
  if (!hasChanges(result.changes)) return;
  for (const up of result.changes.levelUps) {
    bus.emit({ type: 'skill.level_up', skillId: up.skillId, from: up.from, to: up.to });
  }
  for (const skillId of result.changes.unlocked) bus.emit({ type: 'skill.unlocked', skillId });
  for (const skillId of result.changes.mastered) bus.emit({ type: 'skill.mastered', skillId });
}
