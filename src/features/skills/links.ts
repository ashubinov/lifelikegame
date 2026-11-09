/**
 * Rules for attaching skills to tasks and habits: the skill must exist, and with
 * `skills.strict_locks` on a locked skill cannot be newly linked (docs/04-gamification.md §3).
 */
import type { TxRepositories } from '@/db/instance';
import type { Settings } from '@/domain/settings/schema';
import type { SkillLink } from '@/domain/skills/types';
import { skillCurveFromSettings } from '../gamification/rules';
import { SkillError } from './errors';
import { loadSkillGraph } from './load';

/**
 * Throws if any of `skillIds` does not exist, or — with strict locks — is locked and not already
 * among `alreadyLinked` (an existing link to a skill that later got locked stays valid).
 */
export async function assertSkillsLinkable(
  r: Pick<TxRepositories, 'skills'>,
  settings: Settings,
  skillIds: readonly string[],
  alreadyLinked: readonly string[] = [],
): Promise<void> {
  if (skillIds.length === 0) return;
  const graph = await loadSkillGraph(r, skillCurveFromSettings(settings));
  const strict = settings['skills.strict_locks'];
  for (const skillId of skillIds) {
    const status = graph.statuses.get(skillId);
    if (!status) throw new SkillError('not_found', `Skill ${skillId} not found`);
    if (strict && status.state === 'locked' && !alreadyLinked.includes(skillId)) {
      throw new SkillError('skill_locked', `Skill ${skillId} is locked`);
    }
  }
}

export function linkIds(links: readonly SkillLink[]): string[] {
  return links.map((link) => link.skillId);
}
