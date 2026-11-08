import { describe, expect, it } from 'vitest';
import {
  parseDateText,
  parseDurationText,
  parseQuickAdd,
  parseTimeText,
  type QuickAddContext,
} from './quickAdd';

/** Saturday, 7 November 2026 — the date used in docs/features/today-and-tasks.md. */
const ctx: QuickAddContext = { today: '2026-11-07' };
const parse = (text: string, overrides: Partial<QuickAddContext> = {}) =>
  parseQuickAdd(text, { ...ctx, ...overrides });

describe('plain titles', () => {
  it('leaves text without markers untouched', () => {
    const result = parse('Купить молоко и хлеб');
    expect(result.title).toBe('Купить молоко и хлеб');
    expect(result.tokens).toEqual([]);
    expect(result.scheduledDate).toBeNull();
  });

  it('returns an empty title for an empty or marker-only input', () => {
    expect(parse('').title).toBe('');
    expect(parse('   ').title).toBe('');
    expect(parse('завтра').title).toBe('');
  });

  it('does not choke on words that are Object.prototype members', () => {
    expect(parse('constructor toString valueOf').title).toBe('constructor toString valueOf');
  });

  it('collapses extra spaces between remaining words', () => {
    expect(parse('Позвонить   маме   завтра').title).toBe('Позвонить маме');
  });
});

describe('dates (RU + EN)', () => {
  it.each([
    ['сегодня', '2026-11-07'],
    ['today', '2026-11-07'],
    ['завтра', '2026-11-08'],
    ['tomorrow', '2026-11-08'],
    ['послезавтра', '2026-11-09'],
  ])('relative day "%s" → %s', (word, expected) => {
    expect(parse(`Дело ${word}`).scheduledDate).toBe(expected);
  });

  it.each([
    ['пн', '2026-11-09'],
    ['вт', '2026-11-10'],
    ['пятница', '2026-11-13'],
    ['в пятницу', '2026-11-13'],
    ['fri', '2026-11-13'],
    ['on friday', '2026-11-13'],
    ['next monday', '2026-11-09'],
    ['воскресенье', '2026-11-08'],
  ])('weekday "%s" → %s', (phrase, expected) => {
    const result = parse(`Дело ${phrase}`);
    expect(result.scheduledDate).toBe(expected);
    expect(result.title).toBe('Дело');
  });

  it('a weekday equal to today means the next one, not today', () => {
    expect(parse('Дело сб').scheduledDate).toBe('2026-11-14');
  });

  it.each([
    ['через 3 дня', '2026-11-10'],
    ['через 1 день', '2026-11-08'],
    ['через неделю', '2026-11-14'],
    ['через 2 недели', '2026-11-21'],
    ['через месяц', '2026-12-07'],
    ['in 3 days', '2026-11-10'],
    ['in 2 weeks', '2026-11-21'],
  ])('offset "%s" → %s', (phrase, expected) => {
    const result = parse(`Дело ${phrase}`);
    expect(result.scheduledDate).toBe(expected);
    expect(result.title).toBe('Дело');
  });

  it.each([
    ['12.11', '2026-11-12'],
    ['7.11', '2026-11-07'],
    ['05.11', '2027-11-05'], // already passed this year → next year
    ['12.11.2026', '2026-11-12'],
    ['12.11.27', '2027-11-12'],
    ['2026-12-01', '2026-12-01'],
    ['12 ноября', '2026-11-12'],
    ['1 января', '2027-01-01'],
    ['12 nov', '2026-11-12'],
    ['nov 12', '2026-11-12'],
    ['12 november 2027', '2027-11-12'],
    ['3 мая', '2027-05-03'],
  ])('calendar date "%s" → %s', (phrase, expected) => {
    const result = parse(`Дело ${phrase}`);
    expect(result.scheduledDate).toBe(expected);
    expect(result.title).toBe('Дело');
  });

  it('"next week" / "на следующей неделе" → the first day of next week', () => {
    expect(parse('Дело next week').scheduledDate).toBe('2026-11-09');
    expect(parse('Дело на следующей неделе').scheduledDate).toBe('2026-11-09');
    expect(parse('Дело на следующей неделе', { weekStart: 'sunday' }).scheduledDate).toBe(
      '2026-11-08',
    );
  });

  it('ignores impossible dates', () => {
    expect(parse('Дело 31.02').scheduledDate).toBeNull();
    expect(parse('Дело 32 ноября').scheduledDate).toBeNull();
    expect(parse('Дело 12.13').scheduledDate).toBeNull();
  });

  it('finds Feb 29 in the next leap year', () => {
    expect(parse('Дело 29.02').scheduledDate).toBe('2028-02-29');
  });

  it('keeps plain numbers in the title ("главу 3")', () => {
    const result = parse('Прочитать главу 3');
    expect(result.title).toBe('Прочитать главу 3');
    expect(result.scheduledDate).toBeNull();
  });

  it('only the first date wins; a second one stays in the title', () => {
    const result = parse('Дело завтра пятница');
    expect(result.scheduledDate).toBe('2026-11-08');
    expect(result.title).toBe('Дело пятница');
  });
});

describe('time', () => {
  it.each([
    ['в 18:00', '18:00'],
    ['18:30', '18:30'],
    ['в 9:05', '09:05'],
    ['at 9am', '09:00'],
    ['at 9:30pm', '21:30'],
    ['9pm', '21:00'],
    ['at 9', '09:00'],
    ['at 7 pm', '19:00'],
    ['12am', '00:00'],
    ['12pm', '12:00'],
    ['0:15', '00:15'],
  ])('"%s" → %s', (phrase, expected) => {
    const result = parse(`Дело ${phrase}`);
    expect(result.scheduledTime).toBe(expected);
    expect(result.title).toBe('Дело');
  });

  it('rejects out-of-range times', () => {
    expect(parse('Дело в 25:00').scheduledTime).toBeNull();
    expect(parse('Дело 10:75').scheduledTime).toBeNull();
    expect(parse('Дело 13pm').scheduledTime).toBeNull();
  });

  it('does not treat a bare number after "в" as a time', () => {
    const result = parse('Купить в 5 магазинах');
    expect(result.scheduledTime).toBeNull();
    expect(result.title).toBe('Купить в 5 магазинах');
  });

  it('combines with a date: "завтра в 19:00"', () => {
    const result = parse('Встреча завтра в 19:00');
    expect(result).toMatchObject({
      scheduledDate: '2026-11-08',
      scheduledTime: '19:00',
      title: 'Встреча',
    });
  });
});

describe('duration', () => {
  it.each([
    ['30м', 30],
    ['1ч', 60],
    ['2h', 120],
    ['1h30m', 90],
    ['1ч30м', 90],
    ['1ч 30м', 90],
    ['1.5h', 90],
    ['1,5ч', 90],
    ['45 мин', 45],
    ['2 часа', 120],
    ['1 час 30 минут', 90],
    ['90min', 90],
  ])('"%s" → %i minutes', (phrase, minutes) => {
    const result = parse(`Дело ${phrase}`);
    expect(result.durationMinutes).toBe(minutes);
    expect(result.title).toBe('Дело');
  });

  it('does not read "3 м" or a number followed by a word as a duration', () => {
    expect(parse('Дело 3 м').durationMinutes).toBeNull();
    expect(parse('Дело 3 Rust').durationMinutes).toBeNull();
  });

  it('rejects durations over 24 hours', () => {
    expect(parse('Дело 25ч').durationMinutes).toBeNull();
  });
});

describe('deadline (до / due)', () => {
  it.each([
    ['до 15.11', '2026-11-15'],
    ['до пятницы', '2026-11-13'],
    ['до завтра', '2026-11-08'],
    ['due fri', '2026-11-13'],
    ['by friday', '2026-11-13'],
    ['due 15 nov', '2026-11-15'],
  ])('"%s" sets the due date only', (phrase, expected) => {
    const result = parse(`Отчёт ${phrase}`);
    expect(result.dueDate).toBe(expected);
    expect(result.scheduledDate).toBeNull();
    expect(result.title).toBe('Отчёт');
  });

  it('can be combined with a planned date', () => {
    const result = parse('Отчёт завтра до 15.11');
    expect(result).toMatchObject({ scheduledDate: '2026-11-08', dueDate: '2026-11-15' });
  });

  it('leaves "до" alone when no date follows', () => {
    expect(parse('Дойти до дома').title).toBe('Дойти до дома');
  });
});

describe('difficulty and priority', () => {
  it.each([
    ['!1', 'trivial'],
    ['!2', 'easy'],
    ['!3', 'medium'],
    ['!4', 'hard'],
    ['!5', 'epic'],
    ['легко', 'easy'],
    ['сложно', 'hard'],
  ])('"%s" → %s', (marker, difficulty) => {
    expect(parse(`Дело ${marker}`).difficulty).toBe(difficulty);
  });

  it('ignores !0 and !6', () => {
    expect(parse('Дело !0').difficulty).toBeNull();
    expect(parse('Дело !6').title).toBe('Дело !6');
  });

  it.each([
    ['p1', 3],
    ['P2', 2],
    ['p3', 0],
  ])('priority "%s" → %i', (marker, priority) => {
    expect(parse(`Дело ${marker}`).priority).toBe(priority);
  });

  it('does not treat p4 as a priority', () => {
    expect(parse('Дело p4').title).toBe('Дело p4');
  });
});

describe('goal, skill and tag references', () => {
  it('parses @goal, ^skill, #skill:name and #tag', () => {
    const result = parse('Дело @Rust ^Ownership #skill:Borrowing #чтение #Книги');
    expect(result.goalQuery).toBe('Rust');
    expect(result.skillQueries).toEqual(['Ownership', 'Borrowing']);
    expect(result.tags).toEqual(['чтение', 'Книги']);
    expect(result.title).toBe('Дело');
  });

  it('deduplicates tags case-insensitively', () => {
    expect(parse('Дело #Чтение #чтение').tags).toEqual(['Чтение']);
  });

  it('keeps goal and skill markers in the title while those links are disabled', () => {
    const result = parse('Дело @Rust ^Ownership #skill:X #tag', {
      links: { goals: false, skills: false },
    });
    expect(result.goalQuery).toBeNull();
    expect(result.skillQueries).toEqual([]);
    expect(result.title).toBe('Дело @Rust ^Ownership #skill:X');
    expect(result.tags).toEqual(['tag']);
  });

  it('strips trailing punctuation from references', () => {
    expect(parse('Дело #чтение, @Rust.').tags).toEqual(['чтение']);
  });
});

describe('the documented example', () => {
  it('parses a full line', () => {
    const input = 'Прочитать главу 3 Rust Book завтра в 19:00 1ч !3 @Rust ^Ownership #чтение';
    const result = parse(input);
    expect(result).toMatchObject({
      title: 'Прочитать главу 3 Rust Book',
      scheduledDate: '2026-11-08',
      scheduledTime: '19:00',
      durationMinutes: 60,
      difficulty: 'medium',
      goalQuery: 'Rust',
      skillQueries: ['Ownership'],
      tags: ['чтение'],
    });
  });

  it('parses the English equivalent', () => {
    const result = parse('Read Rust Book chapter 3 tomorrow at 7pm 1h !3 #reading due fri');
    expect(result).toMatchObject({
      title: 'Read Rust Book chapter 3',
      scheduledDate: '2026-11-08',
      scheduledTime: '19:00',
      durationMinutes: 60,
      difficulty: 'medium',
      dueDate: '2026-11-13',
      tags: ['reading'],
    });
  });
});

describe('tokens', () => {
  it('reports exact source ranges so the UI can highlight them', () => {
    const input = 'Встреча завтра в 19:00 !3';
    const { tokens } = parse(input);
    expect(tokens.map((t) => [t.kind, t.raw])).toEqual([
      ['date', 'завтра'],
      ['time', 'в 19:00'],
      ['difficulty', '!3'],
    ]);
    for (const token of tokens) expect(input.slice(token.start, token.end)).toBe(token.raw);
  });

  it('lets the user dismiss a recognised token so it stays in the title', () => {
    const result = parse('Прийти sat', { ignore: new Set(['sat']) });
    expect(result.scheduledDate).toBeNull();
    expect(result.title).toBe('Прийти sat');
  });

  it('a dismissed multi-word token is skipped as a whole, not re-matched piece by piece', () => {
    const result = parse('Прийти в sat', { ignore: new Set(['в sat']) });
    expect(result.scheduledDate).toBeNull();
    expect(result.tokens).toEqual([]);
    expect(result.title).toBe('Прийти в sat');
  });
});

describe('single-field helpers', () => {
  it('parseDateText accepts a whole-field date expression', () => {
    expect(parseDateText('завтра', ctx)).toBe('2026-11-08');
    expect(parseDateText('пт', ctx)).toBe('2026-11-13');
    expect(parseDateText('через 3 дня', ctx)).toBe('2026-11-10');
    expect(parseDateText('12.11', ctx)).toBe('2026-11-12');
    expect(parseDateText('завтра что-то', ctx)).toBeNull();
    expect(parseDateText('', ctx)).toBeNull();
    expect(parseDateText('abc', ctx)).toBeNull();
  });

  it('parseTimeText accepts several spellings', () => {
    expect(parseTimeText('18:30')).toBe('18:30');
    expect(parseTimeText('1830')).toBe('18:30');
    expect(parseTimeText('930')).toBe('09:30');
    expect(parseTimeText('9')).toBe('09:00');
    expect(parseTimeText('9pm')).toBe('21:00');
    expect(parseTimeText('25:00')).toBeNull();
    expect(parseTimeText('abc')).toBeNull();
  });

  it('parseDurationText accepts bare minutes and unit forms', () => {
    expect(parseDurationText('90')).toBe(90);
    expect(parseDurationText('1h30m')).toBe(90);
    expect(parseDurationText('2 часа')).toBe(120);
    expect(parseDurationText('0')).toBeNull();
    expect(parseDurationText('1441')).toBeNull();
    expect(parseDurationText('abc')).toBeNull();
  });
});
