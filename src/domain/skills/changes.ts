/**
 * What changed for skills when XP was added: compares the statuses before and after so the UI can
 * announce level-ups, mastery and unlocks (docs/features/skill-tree.md).
 */
import type { SkillStatus } from './state';

export interface SkillLevelUp {
  skillId: string;
  from: number;
  to: number;
}

export interface SkillChanges {
  levelUps: SkillLevelUp[];
  mastered: string[];
  unlocked: string[];
}

export function diffSkillStatuses(
  before: ReadonlyMap<string, SkillStatus>,
  after: ReadonlyMap<string, SkillStatus>,
): SkillChanges {
  const changes: SkillChanges = { levelUps: [], mastered: [], unlocked: [] };
  for (const [skillId, now] of after) {
    const was = before.get(skillId);
    if (!was) continue;
    if (was.state === 'locked' && now.state !== 'locked') {
      changes.unlocked.push(skillId);
    } else if (was.state !== 'locked' && now.effectiveLevel > was.effectiveLevel) {
      changes.levelUps.push({ skillId, from: was.effectiveLevel, to: now.effectiveLevel });
    }
    if (was.state !== 'mastered' && now.state === 'mastered') changes.mastered.push(skillId);
  }
  return changes;
}

export function hasChanges(changes: SkillChanges): boolean {
  return changes.levelUps.length > 0 || changes.mastered.length > 0 || changes.unlocked.length > 0;
}
