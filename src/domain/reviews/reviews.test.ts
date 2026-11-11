import { describe, expect, it } from 'vitest';
import { extractSection, parseReviewSection, renderReviewSection, upsertSection } from './markdown';
import {
  isoWeekLabel,
  isSuggestedDay,
  periodDates,
  previousPeriod,
  reviewPeriod,
  weekLabel,
} from './periods';
import { customKey, customText, questionsForAnswers, reviewQuestions } from './questions';

describe('review periods', () => {
  it('daily, weekly (by week start) and monthly periods', () => {
    expect(reviewPeriod('daily', '2026-11-11')).toEqual({
      type: 'daily',
      start: '2026-11-11',
      end: '2026-11-11',
    });
    expect(reviewPeriod('weekly', '2026-11-11', 'monday')).toMatchObject({
      start: '2026-11-09',
      end: '2026-11-15',
    });
    expect(reviewPeriod('weekly', '2026-11-11', 'sunday')).toMatchObject({
      start: '2026-11-08',
      end: '2026-11-14',
    });
    expect(reviewPeriod('monthly', '2026-02-14')).toMatchObject({
      start: '2026-02-01',
      end: '2026-02-28',
    });
    expect(reviewPeriod('monthly', '2028-02-14').end).toBe('2028-02-29');
    expect(periodDates(reviewPeriod('weekly', '2026-11-11'))).toHaveLength(7);
    expect(previousPeriod(reviewPeriod('monthly', '2026-01-10')).start).toBe('2025-12-01');
  });

  it('ISO week labels, including year boundaries', () => {
    expect(isoWeekLabel('2026-11-11')).toBe('2026-W46');
    expect(isoWeekLabel('2021-01-03')).toBe('2020-W53');
    expect(isoWeekLabel('2024-12-30')).toBe('2025-W01');
    expect(weekLabel(reviewPeriod('weekly', '2026-11-11', 'sunday'))).toBe('2026-W46');
  });

  it('suggests weekly reviews on the chosen day and monthly ones on the last day', () => {
    expect(isSuggestedDay('weekly', '2026-11-15', 7)).toBe(true); // a Sunday
    expect(isSuggestedDay('weekly', '2026-11-14', 7)).toBe(false);
    expect(isSuggestedDay('monthly', '2026-11-30', 7)).toBe(true);
    expect(isSuggestedDay('monthly', '2026-11-29', 7)).toBe(false);
  });
});

describe('review questions', () => {
  it('uses the built-in keys when the list is empty, else the custom text', () => {
    expect(reviewQuestions('daily', { daily: [], weekly: [] }).map((q) => q.key)).toEqual([
      'went_well',
      'blocked',
      'learned',
    ]);
    const custom = reviewQuestions('monthly', {
      daily: [],
      weekly: [' Что дальше? ', '', 'Что дальше?'],
    });
    expect(custom).toEqual([{ key: 'q:Что дальше?', text: 'Что дальше?' }]);
    expect(customText(customKey('X'))).toBe('X');
    expect(customText('went_well')).toBeNull();
  });

  it('keeps answered questions that are no longer in the list', () => {
    const current = reviewQuestions('daily', { daily: [], weekly: [] });
    const shown = questionsForAnswers(current, {
      went_well: 'a',
      'q:Старый вопрос': 'b',
      blank: ' ',
    });
    expect(shown.map((q) => q.key)).toEqual(['went_well', 'blocked', 'learned', 'q:Старый вопрос']);
  });
});

const labels = { mood: 'Настроение', energy: 'Энергия', top3: 'Топ-3 на завтра', ai: 'ИИ' };

function section(over: Partial<Parameters<typeof renderReviewSection>[0]> = {}): string {
  return renderReviewSection({
    heading: 'Итоги дня',
    mood: 4,
    energy: 3,
    labels,
    facts: ['Задачи: 5 из 7', 'XP: +120'],
    answers: [
      { question: 'Что получилось сегодня?', text: 'Закончил главу\nи пробежку' },
      { question: 'Что помешало?', text: '' },
    ],
    top3: ['Позвонить врачу'],
    aiSummary: null,
    ...over,
  });
}

describe('review markdown', () => {
  it('renders the section with the scale, facts, answers and top 3', () => {
    const text = section();
    expect(text).toContain('## Итоги дня');
    expect(text).toContain('- Настроение: 4/5 · Энергия: 3/5');
    expect(text).toContain('### Что получилось сегодня?\n\nЗакончил главу\nи пробежку');
    expect(text).not.toContain('Что помешало?');
    expect(text).toContain('- [ ] Позвонить врачу');
  });

  it('appends to a note without the section and replaces only the section on re-save', () => {
    const note = '# 2026-11-11\n\n## Задачи\n- [ ] x\n\n## Заметки\nмои мысли\n';
    const once = upsertSection(note, 'Итоги дня', section());
    expect(once.startsWith(note.trimEnd())).toBe(true);
    // The user adds text after the section in Obsidian.
    const edited = `${once}\n## Потом\nещё текст\n`;
    const twice = upsertSection(edited, 'Итоги дня', section({ mood: 2 }));
    expect(twice).toContain('## Заметки\nмои мысли');
    expect(twice).toContain('## Потом\nещё текст');
    expect(twice).toContain('Настроение: 2/5');
    expect(twice).not.toContain('Настроение: 4/5');
    expect(twice.match(/## Итоги дня/g)).toHaveLength(1);
    // Re-saving the same section is stable.
    expect(upsertSection(twice, 'Итоги дня', section({ mood: 2 }))).toBe(twice);
  });

  it('handles CRLF notes and an empty note', () => {
    expect(upsertSection('', 'Итоги дня', section())).toBe(section());
    const crlf = '# Day\r\n\r\n## Итоги дня\r\nold\r\n';
    expect(upsertSection(crlf, 'Итоги дня', section())).toBe(`# Day\n\n${section()}`);
  });

  it('round-trips: answers edited in Obsidian are read back', () => {
    const note = upsertSection('# Day\n', 'Итоги дня', section());
    const edited = note.replace('Закончил главу', 'Закончил ДВЕ главы').replace('4/5', '5/5');
    const parsed = parseReviewSection(extractSection(edited, 'Итоги дня') ?? '', labels);
    expect(parsed.mood).toBe(5);
    expect(parsed.energy).toBe(3);
    expect(parsed.answers.get('Что получилось сегодня?')).toBe('Закончил ДВЕ главы\nи пробежку');
    expect(parsed.answers.has('Топ-3 на завтра')).toBe(false);
    expect(extractSection('# nothing', 'Итоги дня')).toBeNull();
  });
});
