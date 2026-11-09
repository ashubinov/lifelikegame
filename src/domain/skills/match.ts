/**
 * Fuzzy skill lookup for `^skill` in quick-add. Same rules as `@goal`
 * (src/domain/goals/match.ts): single-word tokens, hyphens stand for spaces, case and ё/е ignored.
 */
import { goalSlug, normalizeName } from '../goals/match';

export const skillSlug = goalSlug;

const SCORE_EXACT = 100;
const SCORE_PREFIX = 80;
const SCORE_WORD_PREFIX = 60;
const SCORE_INCLUDES = 40;

function score(query: string, name: string): number {
  if (name === query) return SCORE_EXACT;
  if (name.startsWith(query)) return SCORE_PREFIX;
  if (` ${name}`.includes(` ${query}`)) return SCORE_WORD_PREFIX;
  if (name.includes(query)) return SCORE_INCLUDES;
  return 0;
}

/** Skills matching `query`, best first; an empty query lists them in the given order. */
export function matchSkills<T extends { name: string }>(
  query: string,
  skills: readonly T[],
  limit = Number.POSITIVE_INFINITY,
): T[] {
  const q = normalizeName(query);
  if (q === '') return skills.slice(0, limit);
  return skills
    .map((skill, index) => ({ skill, index, score: score(q, normalizeName(skill.name)) }))
    .filter((match) => match.score > 0)
    .sort(
      (a, b) => b.score - a.score || a.skill.name.length - b.skill.name.length || a.index - b.index,
    )
    .slice(0, limit)
    .map((match) => match.skill);
}

export function resolveSkill<T extends { name: string }>(
  query: string,
  skills: readonly T[],
): T | undefined {
  return matchSkills(query, skills, 1)[0];
}
