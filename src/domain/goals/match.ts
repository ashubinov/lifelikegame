/**
 * Fuzzy goal lookup for `@goal` in quick-add (docs/features/today-and-tasks.md "Quick add").
 *
 * Quick-add tokens are single words, so a goal title with spaces is written with hyphens
 * (`@Выучить-английский`). Matching ignores case, `ё`/`е`, and treats `-` / `_` as spaces.
 */

/** Lower-case, `ё` → `е`, `-`/`_` → space, collapsed whitespace. */
export function normalizeName(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[-_]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** The form of a title that fits into one `@word` token: `Выучить английский` → `Выучить-английский`. */
export function goalSlug(title: string): string {
  const words = title.match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.join('-');
}

const SCORE_EXACT = 100;
const SCORE_PREFIX = 80;
const SCORE_WORD_PREFIX = 60;
const SCORE_INCLUDES = 40;

/** How well `query` (already normalised) matches a normalised title; 0 = no match. */
function score(query: string, title: string): number {
  if (title === query) return SCORE_EXACT;
  if (title.startsWith(query)) return SCORE_PREFIX;
  if (title.split(' ').some((word) => word.startsWith(query))) return SCORE_WORD_PREFIX;
  if (` ${title}`.includes(` ${query}`)) return SCORE_WORD_PREFIX;
  if (title.includes(query)) return SCORE_INCLUDES;
  return 0;
}

export interface GoalMatch<T> {
  goal: T;
  score: number;
}

/**
 * Goals matching `query`, best first. An empty query lists every goal in the given order
 * (what the autocomplete shows right after typing `@`).
 */
export function matchGoals<T extends { title: string }>(
  query: string,
  goals: readonly T[],
  limit = Number.POSITIVE_INFINITY,
): GoalMatch<T>[] {
  const q = normalizeName(query);
  if (q === '') return goals.slice(0, limit).map((goal) => ({ goal, score: SCORE_INCLUDES }));
  return goals
    .map((goal, index) => ({ goal, index, score: score(q, normalizeName(goal.title)) }))
    .filter((match) => match.score > 0)
    .sort(
      (a, b) => b.score - a.score || a.goal.title.length - b.goal.title.length || a.index - b.index,
    )
    .slice(0, limit)
    .map(({ goal, score: value }) => ({ goal, score: value }));
}

export interface Mention {
  /** Offsets of the whole `@word` / `^word` in the input (`end` exclusive). */
  start: number;
  end: number;
  /** The text after the `@`. */
  query: string;
}

/**
 * The `@word` (or `^word` with `sigil = '^'`) the caret is in or right after, if any — what the
 * autocomplete completes.
 */
export function activeMention(text: string, caret: number, sigil = '@'): Mention | null {
  const position = Math.min(Math.max(caret, 0), text.length);
  let start = position;
  while (start > 0 && !/\s/u.test(text.charAt(start - 1))) start -= 1;
  let end = position;
  while (end < text.length && !/\s/u.test(text.charAt(end))) end += 1;
  const word = text.slice(start, end);
  if (!word.startsWith(sigil)) return null;
  return { start, end, query: word.slice(1) };
}

/** The single best goal for a typed `@query`, if any matches. */
export function resolveGoal<T extends { title: string }>(
  query: string,
  goals: readonly T[],
): T | undefined {
  return matchGoals(query, goals, 1)[0]?.goal;
}
