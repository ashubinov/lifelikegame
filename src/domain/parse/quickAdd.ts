/**
 * Natural-language quick-add parser (docs/features/today-and-tasks.md "Quick add").
 *
 * One line of text becomes task fields. The input is split into words (keeping their
 * positions so the UI can highlight recognised tokens); at every word the matchers are tried
 * in a fixed order and may swallow several words ("завтра", "в 18:00", "через 3 дня",
 * "12 ноября", "до пятницы"). Anything not recognised stays in the title.
 *
 * Pure: "today" arrives in the context, nothing reads the clock.
 */
import { addDays, addMonths, isoWeekday, makeLogicalDate, startOfWeek } from '../time';
import type { LogicalDate, WeekStart } from '../time';
import type { Difficulty, Priority } from '../tasks/types';
import {
  DATE_PREPOSITIONS,
  DIFFICULTY_WORDS,
  DUE_PREFIXES,
  HOUR_UNITS_LONG,
  HOUR_UNITS_SHORT,
  lookup,
  MINUTE_UNITS_LONG,
  MINUTE_UNITS_SHORT,
  MONTHS,
  NEXT_WEEK_PHRASES,
  OFFSET_PREFIXES,
  OFFSET_UNITS,
  RELATIVE_DAYS,
  TIME_PREFIXES,
  WEEKDAYS,
} from './lexicon';

export interface QuickAddContext {
  /** The current logical date; relative dates are resolved against it. */
  today: LogicalDate;
  weekStart?: WeekStart;
  /**
   * Whether `@goal` and `^skill` / `#skill:name` are recognised. Until goals and skills exist
   * (M2 / M4) the UI turns them off so the text simply stays in the title.
   */
  links?: { goals?: boolean; skills?: boolean };
  /** Lower-cased raw token texts the user dismissed; they are left in the title. */
  ignore?: ReadonlySet<string>;
}

export type QuickAddTokenKind =
  'date' | 'time' | 'duration' | 'due' | 'difficulty' | 'priority' | 'goal' | 'skill' | 'tag';

export interface QuickAddToken {
  kind: QuickAddTokenKind;
  /** Offsets into the original input (`end` exclusive). */
  start: number;
  end: number;
  /** The source text of the token. */
  raw: string;
  /** Normalised value: date / `HH:mm` / minutes / difficulty / priority / name. */
  value: string | number;
}

export interface QuickAddResult {
  title: string;
  scheduledDate: LogicalDate | null;
  scheduledTime: string | null;
  durationMinutes: number | null;
  dueDate: LogicalDate | null;
  difficulty: Difficulty | null;
  priority: Priority | null;
  goalQuery: string | null;
  skillQueries: string[];
  tags: string[];
  tokens: QuickAddToken[];
}

// ---- Words -----------------------------------------------------------------------

export interface Word {
  /** As typed. */
  text: string;
  /** Lower-case, trailing `. , ;` removed — what matchers compare. */
  norm: string;
  start: number;
  end: number;
}

export function tokenize(input: string): Word[] {
  const words: Word[] = [];
  for (const match of input.matchAll(/\S+/gu)) {
    const text = match[0];
    const lower = text.toLowerCase();
    const trimmed = lower.replace(/[.,;]+$/u, '');
    words.push({
      text,
      norm: trimmed.length > 0 ? trimmed : lower,
      start: match.index,
      end: match.index + text.length,
    });
  }
  return words;
}

export interface Match<T> {
  value: T;
  /** How many words the match used. */
  consumed: number;
}

interface ScanContext {
  today: LogicalDate;
  weekStart: WeekStart;
}

const NUMBER = /^\d+$/u;

// ---- Dates -----------------------------------------------------------------------

/** First date with this day and month that is today or later (a later year if needed). */
function nextOccurrence(day: number, month: number, today: LogicalDate): LogicalDate | undefined {
  const thisYear = Number(today.slice(0, 4));
  // Up to 8 years ahead so Feb 29 finds the next leap year.
  for (let year = thisYear; year <= thisYear + 8; year += 1) {
    const candidate = makeLogicalDate(year, month, day);
    if (candidate !== undefined && candidate >= today) return candidate;
  }
  return undefined;
}

function nextWeekday(isoDay: number, today: LogicalDate): LogicalDate {
  const delta = (isoDay - isoWeekday(today) + 7) % 7 || 7;
  return addDays(today, delta);
}

function applyOffset(
  today: LogicalDate,
  amount: number,
  unit: 'day' | 'week' | 'month',
): LogicalDate {
  if (unit === 'day') return addDays(today, amount);
  if (unit === 'week') return addDays(today, amount * 7);
  return addMonths(today, amount);
}

function wordsMatch(words: readonly Word[], at: number, phrase: readonly string[]): boolean {
  return phrase.every((part, offset) => words[at + offset]?.norm === part);
}

/** Date expressions that do not start with a preposition. */
function scanDateCore(
  words: readonly Word[],
  i: number,
  ctx: ScanContext,
): Match<LogicalDate> | null {
  const word = words[i];
  if (!word) return null;
  const { norm } = word;

  const relative = lookup(RELATIVE_DAYS, norm);
  if (relative !== undefined) return { value: addDays(ctx.today, relative), consumed: 1 };

  for (const phrase of NEXT_WEEK_PHRASES) {
    if (wordsMatch(words, i, phrase)) {
      return {
        value: addDays(startOfWeek(ctx.today, ctx.weekStart), 7),
        consumed: phrase.length,
      };
    }
  }

  if (OFFSET_PREFIXES.has(norm)) {
    const next = words[i + 1];
    if (next && NUMBER.test(next.norm)) {
      const unit = lookup(OFFSET_UNITS, words[i + 2]?.norm ?? '');
      const amount = Number(next.norm);
      if (unit && amount >= 1 && amount <= 1000) {
        return { value: applyOffset(ctx.today, amount, unit), consumed: 3 };
      }
    } else if (next) {
      // "через неделю", "через месяц": a bare unit means one of it.
      const unit = lookup(OFFSET_UNITS, next.norm);
      if (unit) return { value: applyOffset(ctx.today, 1, unit), consumed: 2 };
    }
    return null;
  }

  const weekday = lookup(WEEKDAYS, norm);
  if (weekday !== undefined) return { value: nextWeekday(weekday, ctx.today), consumed: 1 };

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(norm);
  if (iso) {
    const date = makeLogicalDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    return date ? { value: date, consumed: 1 } : null;
  }

  // 12.11, 12.11.26, 12.11.2026
  const numeric = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{2}|\d{4}))?$/u.exec(norm);
  if (numeric) {
    const day = Number(numeric[1]);
    const month = Number(numeric[2]);
    const yearText = numeric[3];
    if (yearText === undefined) {
      const date = nextOccurrence(day, month, ctx.today);
      return date ? { value: date, consumed: 1 } : null;
    }
    const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
    const date = makeLogicalDate(year, month, day);
    return date ? { value: date, consumed: 1 } : null;
  }

  return scanDayMonth(words, i, ctx);
}

/** "12 ноября", "12 nov 2027", "nov 12", "november 12 2027". */
function scanDayMonth(
  words: readonly Word[],
  i: number,
  ctx: ScanContext,
): Match<LogicalDate> | null {
  const first = words[i];
  const second = words[i + 1];
  if (!first || !second) return null;

  let day: number;
  let month: number | undefined;
  if (NUMBER.test(first.norm)) {
    day = Number(first.norm);
    month = lookup(MONTHS, second.norm);
  } else {
    month = lookup(MONTHS, first.norm);
    if (!NUMBER.test(second.norm)) return null;
    day = Number(second.norm);
  }
  if (month === undefined || day < 1 || day > 31) return null;

  const yearWord = words[i + 2];
  const year =
    yearWord && /^\d{4}$/u.test(yearWord.norm) && Number(yearWord.norm) >= 2000
      ? Number(yearWord.norm)
      : undefined;
  const consumed = year === undefined ? 2 : 3;

  const date =
    year === undefined ? nextOccurrence(day, month, ctx.today) : makeLogicalDate(year, month, day);
  return date ? { value: date, consumed } : null;
}

/** A date with an optional leading preposition ("в пятницу", "on fri", "next monday"). */
export function scanDate(
  words: readonly Word[],
  i: number,
  ctx: ScanContext,
): Match<LogicalDate> | null {
  const word = words[i];
  if (!word) return null;
  if (DATE_PREPOSITIONS.has(word.norm)) {
    const inner = scanDateCore(words, i + 1, ctx);
    // The preposition only belongs to weekdays and calendar dates, not to "tomorrow".
    const next = words[i + 1];
    const relative = next ? lookup(RELATIVE_DAYS, next.norm) !== undefined : false;
    if (inner && !relative) return { value: inner.value, consumed: inner.consumed + 1 };
  }
  return scanDateCore(words, i, ctx);
}

// ---- Time ------------------------------------------------------------------------

function toTime(hour: number, minute: number, meridiem: string | undefined): string | null {
  if (minute < 0 || minute > 59) return null;
  let h = hour;
  if (meridiem) {
    if (h < 1 || h > 12) return null;
    if (meridiem === 'am') h = h === 12 ? 0 : h;
    else h = h === 12 ? 12 : h + 12;
  } else if (h < 0 || h > 23) {
    return null;
  }
  return `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** "в 18:00", "18:30", "at 9am", "9:30 pm", "at 9". */
export function scanTime(words: readonly Word[], i: number): Match<string> | null {
  const first = words[i];
  if (!first) return null;
  const hasPrefix = TIME_PREFIXES.has(first.norm);
  const at = hasPrefix ? i + 1 : i;
  const word = words[at];
  if (!word) return null;
  const lead = at - i;

  const clock = /^(\d{1,2}):(\d{2})(am|pm)?$/u.exec(word.norm);
  if (clock) {
    let meridiem = clock[3];
    let consumed = lead + 1;
    const after = words[at + 1]?.norm;
    if (!meridiem && (after === 'am' || after === 'pm')) {
      meridiem = after;
      consumed += 1;
    }
    const time = toTime(Number(clock[1]), Number(clock[2]), meridiem);
    return time ? { value: time, consumed } : null;
  }

  const hourOnly = /^(\d{1,2})(am|pm)$/u.exec(word.norm);
  if (hourOnly) {
    const time = toTime(Number(hourOnly[1]), 0, hourOnly[2]);
    return time ? { value: time, consumed: lead + 1 } : null;
  }

  // "at 9" / "at 9 pm": a bare hour is only trusted after the English "at".
  if (first.norm === 'at' && NUMBER.test(word.norm)) {
    const after = words[at + 1]?.norm;
    const meridiem = after === 'am' || after === 'pm' ? after : undefined;
    const time = toTime(Number(word.norm), 0, meridiem);
    return time ? { value: time, consumed: lead + 1 + (meridiem ? 1 : 0) } : null;
  }
  return null;
}

// ---- Duration --------------------------------------------------------------------

type DurationUnit = 'h' | 'm';

function unitOf(text: string, allowShort: boolean): DurationUnit | null {
  if (HOUR_UNITS_LONG.has(text) || (allowShort && HOUR_UNITS_SHORT.has(text))) return 'h';
  if (MINUTE_UNITS_LONG.has(text) || (allowShort && MINUTE_UNITS_SHORT.has(text))) return 'm';
  return null;
}

const toNumber = (text: string): number => Number(text.replace(',', '.'));

interface Component {
  minutes: number;
  unit: DurationUnit;
  consumed: number;
}

function scanDurationComponent(words: readonly Word[], i: number): Component | null {
  const word = words[i];
  if (!word) return null;

  // Glued: "30м", "1.5h", "2часа".
  const glued = /^(\d+(?:[.,]\d+)?)([\p{L}]+)$/u.exec(word.norm);
  if (glued) {
    const unit = unitOf(glued[2] ?? '', true);
    if (!unit) return null;
    const amount = toNumber(glued[1] ?? '');
    return { minutes: unit === 'h' ? amount * 60 : amount, unit, consumed: 1 };
  }

  // Spaced: "30 мин", "2 часа" (long unit words only, so "3 м" is never a duration).
  if (/^\d+(?:[.,]\d+)?$/u.test(word.norm)) {
    const unit = unitOf(words[i + 1]?.norm ?? '', false);
    if (!unit) return null;
    const amount = toNumber(word.norm);
    return { minutes: unit === 'h' ? amount * 60 : amount, unit, consumed: 2 };
  }
  return null;
}

/** "30м", "1ч", "1h30m", "1ч 30м", "2 часа", "90 мин". Result in whole minutes (1…1440). */
export function scanDuration(words: readonly Word[], i: number): Match<number> | null {
  const word = words[i];
  if (!word) return null;

  // "1ч30м" / "1h30m" written as one word.
  const compound = /^(\d+(?:[.,]\d+)?)([\p{L}]+?)(\d+)([\p{L}]+)$/u.exec(word.norm);
  if (compound) {
    const big = unitOf(compound[2] ?? '', true);
    const small = unitOf(compound[4] ?? '', true);
    if (big === 'h' && small === 'm') {
      const minutes = Math.round(toNumber(compound[1] ?? '') * 60 + Number(compound[3]));
      return minutes >= 1 && minutes <= 1440 ? { value: minutes, consumed: 1 } : null;
    }
    return null;
  }

  const first = scanDurationComponent(words, i);
  if (!first) return null;
  let minutes = first.minutes;
  let consumed = first.consumed;
  if (first.unit === 'h') {
    const second = scanDurationComponent(words, i + consumed);
    if (second?.unit === 'm') {
      minutes += second.minutes;
      consumed += second.consumed;
    }
  }
  const total = Math.round(minutes);
  return total >= 1 && total <= 1440 ? { value: total, consumed } : null;
}

// ---- The parser ---------------------------------------------------------------------

const DIFFICULTY_BY_DIGIT: Record<string, Difficulty> = {
  '1': 'trivial',
  '2': 'easy',
  '3': 'medium',
  '4': 'hard',
  '5': 'epic',
};

/** `p1` is the most urgent: 3 = critical, 2 = high, `p3` = low (0). No marker = normal (1). */
const PRIORITY_BY_MARKER: Record<string, Priority> = { '1': 3, '2': 2, '3': 0 };

const NAME = '[\\p{L}\\p{N}_-]+';

interface Hit {
  kind: QuickAddTokenKind;
  value: string | number;
  consumed: number;
}

function matchAt(
  words: readonly Word[],
  i: number,
  ctx: ScanContext,
  links: { goals: boolean; skills: boolean },
): Hit | null {
  const word = words[i];
  if (!word) return null;

  const time = scanTime(words, i);
  if (time) return { kind: 'time', value: time.value, consumed: time.consumed };

  const duration = scanDuration(words, i);
  if (duration) return { kind: 'duration', value: duration.value, consumed: duration.consumed };

  if (DUE_PREFIXES.has(word.norm)) {
    const date = scanDate(words, i + 1, ctx);
    if (date) return { kind: 'due', value: date.value, consumed: date.consumed + 1 };
    return null;
  }

  const date = scanDate(words, i, ctx);
  if (date) return { kind: 'date', value: date.value, consumed: date.consumed };

  const bang = /^!([1-5])$/u.exec(word.norm);
  if (bang)
    return { kind: 'difficulty', value: DIFFICULTY_BY_DIGIT[bang[1] ?? ''] ?? 'easy', consumed: 1 };
  const difficultyWord = lookup(DIFFICULTY_WORDS, word.norm);
  if (difficultyWord) return { kind: 'difficulty', value: difficultyWord, consumed: 1 };

  const priority = /^p([1-3])$/u.exec(word.norm);
  if (priority)
    return { kind: 'priority', value: PRIORITY_BY_MARKER[priority[1] ?? ''] ?? 1, consumed: 1 };

  if (links.skills) {
    const skill =
      new RegExp(`^#skill:(${NAME})$`, 'iu').exec(word.text.replace(/[.,;]+$/u, '')) ??
      new RegExp(`^\\^(${NAME})$`, 'u').exec(word.text.replace(/[.,;]+$/u, ''));
    if (skill?.[1]) return { kind: 'skill', value: skill[1], consumed: 1 };
  }
  if (links.goals) {
    const goal = new RegExp(`^@(${NAME})$`, 'u').exec(word.text.replace(/[.,;]+$/u, ''));
    if (goal?.[1]) return { kind: 'goal', value: goal[1], consumed: 1 };
  }
  const tag = new RegExp(`^#(${NAME})$`, 'u').exec(word.text.replace(/[.,;]+$/u, ''));
  if (tag?.[1]) return { kind: 'tag', value: tag[1], consumed: 1 };

  return null;
}

/** Kinds that hold a single value; the first occurrence wins and later ones stay in the title. */
const SINGLE: ReadonlySet<QuickAddTokenKind> = new Set([
  'date',
  'time',
  'duration',
  'due',
  'difficulty',
  'priority',
  'goal',
]);

export function parseQuickAdd(input: string, context: QuickAddContext): QuickAddResult {
  const scan: ScanContext = { today: context.today, weekStart: context.weekStart ?? 'monday' };
  const links = { goals: context.links?.goals ?? true, skills: context.links?.skills ?? true };
  const words = tokenize(input);

  const result: QuickAddResult = {
    title: '',
    scheduledDate: null,
    scheduledTime: null,
    durationMinutes: null,
    dueDate: null,
    difficulty: null,
    priority: null,
    goalQuery: null,
    skillQueries: [],
    tags: [],
    tokens: [],
  };

  const used = new Set<QuickAddTokenKind>();
  const swallowed = new Set<number>();

  let i = 0;
  while (i < words.length) {
    const hit = matchAt(words, i, scan, links);
    const first = words[i];
    const last = words[i + (hit?.consumed ?? 1) - 1];
    if (!hit || !first || !last) {
      i += 1;
      continue;
    }
    const raw = input.slice(first.start, last.end);
    const dismissed = context.ignore?.has(raw.toLowerCase()) ?? false;
    if (dismissed || (SINGLE.has(hit.kind) && used.has(hit.kind))) {
      // Skip the whole phrase: its inner words must not be re-matched on their own
      // ("в sat" dismissed must not turn into "sat" matching alone).
      i += hit.consumed;
      continue;
    }

    used.add(hit.kind);
    result.tokens.push({
      kind: hit.kind,
      start: first.start,
      end: last.end,
      raw,
      value: hit.value,
    });
    for (let k = 0; k < hit.consumed; k += 1) swallowed.add(i + k);

    switch (hit.kind) {
      case 'date':
        result.scheduledDate = hit.value as LogicalDate;
        break;
      case 'time':
        result.scheduledTime = hit.value as string;
        break;
      case 'duration':
        result.durationMinutes = hit.value as number;
        break;
      case 'due':
        result.dueDate = hit.value as LogicalDate;
        break;
      case 'difficulty':
        result.difficulty = hit.value as Difficulty;
        break;
      case 'priority':
        result.priority = hit.value as Priority;
        break;
      case 'goal':
        result.goalQuery = hit.value as string;
        break;
      case 'skill':
        result.skillQueries.push(hit.value as string);
        break;
      case 'tag': {
        const tag = hit.value as string;
        if (!result.tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) {
          result.tags.push(tag);
        }
        break;
      }
    }
    i += hit.consumed;
  }

  result.title = words
    .filter((_, index) => !swallowed.has(index))
    .map((word) => word.text)
    .join(' ')
    .trim();
  return result;
}

// ---- Single-field helpers for date / time / duration inputs ----------------------------

/** Parses text typed into a date field ("завтра", "пт", "12.11", "через 3 дня"). */
export function parseDateText(input: string, context: QuickAddContext): LogicalDate | null {
  const words = tokenize(input.trim());
  if (words.length === 0) return null;
  const match = scanDate(words, 0, {
    today: context.today,
    weekStart: context.weekStart ?? 'monday',
  });
  return match?.consumed === words.length ? match.value : null;
}

/** Parses text typed into a time field ("18:30", "1830", "9", "9pm"). Returns `HH:mm`. */
export function parseTimeText(input: string): string | null {
  const words = tokenize(input.trim());
  if (words.length === 0) return null;
  const match = scanTime(words, 0);
  if (match?.consumed === words.length) return match.value;
  if (words.length === 1) {
    const compact = /^(\d{1,2})(?::?(\d{2}))?$/u.exec(words[0]?.norm ?? '');
    if (compact) {
      const text = compact[0];
      const hasMinutes = compact[2] !== undefined;
      // "930" is 9:30, "1830" is 18:30, "9" is 9:00.
      if (!hasMinutes && text.length === 3) {
        return toTime(Number(text.slice(0, 1)), Number(text.slice(1)), undefined);
      }
      if (!hasMinutes && text.length === 4) {
        return toTime(Number(text.slice(0, 2)), Number(text.slice(2)), undefined);
      }
      return toTime(Number(compact[1]), Number(compact[2] ?? 0), undefined);
    }
  }
  return null;
}

/** Parses text typed into a duration field ("90", "1h30m", "2 часа"). Returns minutes. */
export function parseDurationText(input: string): number | null {
  const words = tokenize(input.trim());
  if (words.length === 0) return null;
  const match = scanDuration(words, 0);
  if (match?.consumed === words.length) return match.value;
  if (words.length === 1 && /^\d+$/u.test(words[0]?.norm ?? '')) {
    const minutes = Number(words[0]?.norm);
    return minutes >= 1 && minutes <= 1440 ? minutes : null;
  }
  return null;
}
