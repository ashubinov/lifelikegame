// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import { createI18n } from '@/i18n';
import { Section } from './Section';
import { matchesSearch, normalizeSearch, SettingsSearchContext } from './search';
import { SettingRow } from './SettingRow';

let i18n: Awaited<ReturnType<typeof createI18n>>;

beforeAll(async () => {
  i18n = await createI18n('ru', { react: true });
});

function Page({ query }: { query: string }): ReactElement {
  return (
    <I18nextProvider i18n={i18n}>
      <SettingsSearchContext.Provider
        value={{ query: normalizeSearch(query), sectionMatched: false }}
      >
        <Section title="Внешний вид">
          <SettingRow label="Шрифт" description="Любой установленный">
            {() => <span>font-control</span>}
          </SettingRow>
          <SettingRow label="Фон" keywords="обои wallpaper">
            {() => <span>background-control</span>}
          </SettingRow>
        </Section>
        <Section title="Данные">
          <SettingRow label="Корзина">{() => <span>trash-control</span>}</SettingRow>
        </Section>
      </SettingsSearchContext.Provider>
    </I18nextProvider>
  );
}

describe('settings search', () => {
  it('normalises case, ё and spaces and needs every word', () => {
    expect(normalizeSearch('  ЁЛКА   Зелёная ')).toBe('елка зеленая');
    expect(matchesSearch('елка зел', 'Ёлка зелёная')).toBe(true);
    expect(matchesSearch('елка синяя', 'Ёлка зелёная')).toBe(false);
    expect(matchesSearch('', 'anything')).toBe(true);
  });

  it('shows everything without a query', () => {
    render(<Page query="" />);
    for (const text of ['font-control', 'background-control', 'trash-control']) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });

  it('keeps only matching rows, by label, description or keywords', () => {
    const { rerender } = render(<Page query="шрифт" />);
    expect(screen.getByText('font-control')).toBeInTheDocument();
    expect(screen.queryByText('background-control')).toBeNull();
    expect(screen.queryByText('trash-control')).toBeNull();

    rerender(<Page query="обои" />);
    expect(screen.getByText('background-control')).toBeInTheDocument();
    expect(screen.queryByText('font-control')).toBeNull();
  });

  it('a matching section title shows its whole section', () => {
    render(<Page query="внешний" />);
    expect(screen.getByText('font-control')).toBeInTheDocument();
    expect(screen.getByText('background-control')).toBeInTheDocument();
    expect(screen.queryByText('trash-control')).toBeNull();
  });
});
