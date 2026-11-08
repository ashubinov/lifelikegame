/**
 * Word lists for the quick-add parser (Russian and English). All keys are lower-case; the
 * parser lower-cases input before looking words up.
 */

/** Relative day words → offset in days from today. */
export const RELATIVE_DAYS: Readonly<Record<string, number>> = {
  сегодня: 0,
  today: 0,
  завтра: 1,
  tomorrow: 1,
  tmrw: 1,
  послезавтра: 2,
};

/** ISO weekday numbers: Monday = 1 … Sunday = 7. Includes the case forms people actually type. */
export const WEEKDAYS: Readonly<Record<string, number>> = {
  // Russian: nominative, accusative and genitive ("в пятницу", "до пятницы") plus short forms
  понедельник: 1,
  понедельника: 1,
  пн: 1,
  вторник: 2,
  вторника: 2,
  вт: 2,
  среда: 3,
  среду: 3,
  среды: 3,
  ср: 3,
  четверг: 4,
  четверга: 4,
  чт: 4,
  пятница: 5,
  пятницу: 5,
  пятницы: 5,
  пт: 5,
  суббота: 6,
  субботу: 6,
  субботы: 6,
  сб: 6,
  воскресенье: 7,
  воскресенья: 7,
  вс: 7,
  // English
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
  sunday: 7,
  sun: 7,
};

/** Month numbers 1…12 (Russian nominative/genitive/short, English full/short). */
export const MONTHS: Readonly<Record<string, number>> = {
  январь: 1,
  января: 1,
  янв: 1,
  january: 1,
  jan: 1,
  февраль: 2,
  февраля: 2,
  фев: 2,
  февр: 2,
  february: 2,
  feb: 2,
  март: 3,
  марта: 3,
  мар: 3,
  march: 3,
  апрель: 4,
  апреля: 4,
  апр: 4,
  april: 4,
  apr: 4,
  май: 5,
  мая: 5,
  may: 5,
  июнь: 6,
  июня: 6,
  июн: 6,
  june: 6,
  jun: 6,
  июль: 7,
  июля: 7,
  июл: 7,
  july: 7,
  jul: 7,
  август: 8,
  августа: 8,
  авг: 8,
  august: 8,
  aug: 8,
  сентябрь: 9,
  сентября: 9,
  сен: 9,
  сент: 9,
  september: 9,
  sep: 9,
  sept: 9,
  октябрь: 10,
  октября: 10,
  окт: 10,
  october: 10,
  oct: 10,
  ноябрь: 11,
  ноября: 11,
  ноя: 11,
  нояб: 11,
  november: 11,
  nov: 11,
  декабрь: 12,
  декабря: 12,
  дек: 12,
  december: 12,
  dec: 12,
};

export type OffsetUnit = 'day' | 'week' | 'month';

/** "через 3 дня" / "in 2 weeks": unit words → unit. */
export const OFFSET_UNITS: Readonly<Record<string, OffsetUnit>> = {
  день: 'day',
  дня: 'day',
  дней: 'day',
  day: 'day',
  days: 'day',
  неделя: 'week',
  неделю: 'week',
  недели: 'week',
  недель: 'week',
  week: 'week',
  weeks: 'week',
  месяц: 'month',
  месяца: 'month',
  месяцев: 'month',
  month: 'month',
  months: 'month',
};

export const OFFSET_PREFIXES: ReadonlySet<string> = new Set(['через', 'in']);

/** Words that may stand in front of a date ("в пятницу", "on fri", "next fri"). */
export const DATE_PREPOSITIONS: ReadonlySet<string> = new Set(['в', 'во', 'on', 'next', 'this']);

/** Words that introduce a deadline ("до 15.11", "due fri"). */
export const DUE_PREFIXES: ReadonlySet<string> = new Set(['до', 'due', 'by']);

/** Words that introduce a clock time ("в 18:00", "at 9am"). */
export const TIME_PREFIXES: ReadonlySet<string> = new Set(['в', 'at']);

/** "next week" in its spoken forms (each entry is a word sequence). */
export const NEXT_WEEK_PHRASES: readonly (readonly string[])[] = [
  ['next', 'week'],
  ['на', 'следующей', 'неделе'],
  ['на', 'след', 'неделе'],
  ['на', 'следующую', 'неделю'],
];

/** Unit words that are safe to use with a space ("30 мин", "2 часа"). */
export const HOUR_UNITS_LONG: ReadonlySet<string> = new Set([
  'час',
  'часа',
  'часов',
  'hour',
  'hours',
]);
export const MINUTE_UNITS_LONG: ReadonlySet<string> = new Set([
  'мин',
  'минут',
  'минуты',
  'минуту',
  'min',
  'mins',
  'minute',
  'minutes',
]);
/** Short units are only accepted glued to the number ("30м", "1h"). */
export const HOUR_UNITS_SHORT: ReadonlySet<string> = new Set(['ч', 'h', 'hr', 'hrs']);
export const MINUTE_UNITS_SHORT: ReadonlySet<string> = new Set(['м', 'm']);

/** Words for difficulty: "легко" → easy, "сложно" → hard. */
export const DIFFICULTY_WORDS: Readonly<Record<string, 'easy' | 'hard'>> = {
  легко: 'easy',
  сложно: 'hard',
};

/**
 * Own-property lookup. Plain `table[word]` would answer "constructor" or "toString" with a
 * function from `Object.prototype`, so every table is read through this.
 */
export function lookup<T>(table: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}
