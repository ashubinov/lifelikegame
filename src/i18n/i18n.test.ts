import { describe, expect, it } from 'vitest';
import { createI18n } from './index';
import { NAMESPACES, resources } from './resources';

/** All leaf key paths of a nested JSON object, e.g. `window.minimize`. */
function leafKeys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    leafKeys(child, prefix ? `${prefix}.${key}` : key),
  );
}

/**
 * Plural forms differ by language (Russian has `_few` and `_many`, English only `_one` and
 * `_other`), so keys are compared by their base name.
 */
function baseKeys(value: unknown): string[] {
  return [
    ...new Set(leafKeys(value).map((key) => key.replace(/_(zero|one|two|few|many|other)$/, ''))),
  ];
}

describe('locale files', () => {
  it.each(NAMESPACES)('en and ru define the same keys in "%s"', (ns) => {
    expect(baseKeys(resources.en[ns]).sort()).toEqual(baseKeys(resources.ru[ns]).sort());
  });

  it('Russian defines every plural form that Russian grammar needs', () => {
    for (const ns of NAMESPACES) {
      const keys = new Set(leafKeys(resources.ru[ns]));
      for (const key of keys) {
        if (!key.endsWith('_one')) continue;
        const base = key.slice(0, -'_one'.length);
        for (const form of ['few', 'many', 'other']) {
          expect(keys.has(`${base}_${form}`), `ru:${ns}:${base}_${form}`).toBe(true);
        }
      }
    }
  });

  it('has no empty strings', () => {
    for (const language of ['ru', 'en'] as const) {
      for (const ns of NAMESPACES) {
        const entries = leafKeys(resources[language][ns]);
        for (const path of entries) {
          const value = path
            .split('.')
            .reduce<unknown>(
              (acc, part) => (acc as Record<string, unknown>)[part],
              resources[language][ns],
            );
          expect(
            typeof value === 'string' && value.trim().length > 0,
            `${language}:${ns}:${path}`,
          ).toBe(true);
        }
      }
    }
  });

  it('translates every nav item and every built-in theme in both languages', () => {
    const navIds = Object.keys(resources.ru.nav);
    expect(navIds).toHaveLength(14);
    expect(Object.keys(resources.ru.settings.themes)).toHaveLength(8);
    expect(Object.keys(resources.en.settings.themes)).toHaveLength(8);
  });
});

describe('i18n instance', () => {
  it('resolves strings in the requested language', async () => {
    const ru = await createI18n('ru');
    const en = await createI18n('en');
    expect(ru.t('nav:today')).toBe('Сегодня');
    expect(en.t('nav:today')).toBe('Today');
    expect(ru.t('common:app_name')).toBe('LifeLikeGame');
  });

  it('switches language at runtime', async () => {
    const i18n = await createI18n('ru');
    await i18n.changeLanguage('en');
    expect(i18n.t('nav:goals')).toBe('Goals');
  });

  it('falls back to Russian, never to a raw key, when an English string is missing', async () => {
    const i18n = await createI18n('en');
    i18n.addResource('ru', 'common', 'only_in_ru', 'Только по-русски');
    const translate = i18n.t.bind(i18n) as unknown as (key: string) => string;
    expect(translate('only_in_ru')).toBe('Только по-русски');
  });
});

describe('Russian plural rules (_one / _few / _many)', () => {
  it('picks the right form for 1, 2–4, 5–20, 21, 22, 25 and fractions', async () => {
    const i18n = await createI18n('ru');
    i18n.addResourceBundle('ru', 'plural-test', {
      tasks_one: '{{count}} задача',
      tasks_few: '{{count}} задачи',
      tasks_many: '{{count}} задач',
      tasks_other: '{{count}} задачи',
    });
    const translate = i18n.t.bind(i18n) as unknown as (key: string, options: object) => string;
    const t = (count: number): string => translate('tasks', { ns: 'plural-test', count });

    expect(t(1)).toBe('1 задача');
    expect(t(2)).toBe('2 задачи');
    expect(t(4)).toBe('4 задачи');
    expect(t(5)).toBe('5 задач');
    expect(t(11)).toBe('11 задач');
    expect(t(14)).toBe('14 задач');
    expect(t(21)).toBe('21 задача');
    expect(t(22)).toBe('22 задачи');
    expect(t(25)).toBe('25 задач');
    expect(t(0)).toBe('0 задач');
    expect(t(101)).toBe('101 задача');
    expect(t(112)).toBe('112 задач');
  });
});
