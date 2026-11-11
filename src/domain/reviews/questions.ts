/**
 * Review questions. The built-in ones are stable keys translated in the UI; the user's own list
 * (`reviews.daily_questions` / `reviews.weekly_questions`, empty = built-in) is stored as text.
 * `reviews.answers` maps a question key to the answer: a built-in key, or `q:<question text>`.
 */
import type { ReviewType } from './periods';

export const BUILTIN_QUESTIONS: Readonly<Record<ReviewType, readonly string[]>> = {
  daily: ['went_well', 'blocked', 'learned'],
  weekly: ['main_win', 'not_worked', 'next_focus'],
  monthly: ['main_win', 'not_worked', 'next_focus'],
};

export interface ReviewQuestion {
  key: string;
  /** `null` for a built-in question (the UI translates `key`). */
  text: string | null;
}

const CUSTOM_PREFIX = 'q:';

export function customKey(text: string): string {
  return `${CUSTOM_PREFIX}${text.trim()}`;
}

/** The text of a custom key, or `null` for a built-in one. */
export function customText(key: string): string | null {
  return key.startsWith(CUSTOM_PREFIX) ? key.slice(CUSTOM_PREFIX.length) : null;
}

/**
 * The questions to ask. Monthly reviews use the weekly list (there is no separate setting).
 * Blank and duplicate custom questions are dropped.
 */
export function reviewQuestions(
  type: ReviewType,
  custom: { daily: readonly string[]; weekly: readonly string[] },
): ReviewQuestion[] {
  const list = type === 'daily' ? custom.daily : custom.weekly;
  const cleaned = [...new Set(list.map((q) => q.trim()).filter((q) => q.length > 0))];
  if (cleaned.length === 0) return BUILTIN_QUESTIONS[type].map((key) => ({ key, text: null }));
  return cleaned.map((text) => ({ key: customKey(text), text }));
}

/**
 * The questions shown when a saved review is opened: the current ones, plus any key the review
 * has an answer for that is no longer in the list (so nothing written is ever hidden).
 */
export function questionsForAnswers(
  current: readonly ReviewQuestion[],
  answers: Readonly<Record<string, string>>,
): ReviewQuestion[] {
  const known = new Set(current.map((q) => q.key));
  const extra = Object.keys(answers)
    .filter((key) => !known.has(key) && (answers[key] ?? '').trim().length > 0)
    .map((key) => ({ key, text: customText(key) }));
  return [...current, ...extra];
}
