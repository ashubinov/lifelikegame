/**
 * Settings search (docs/features/settings.md: "a search box that filters individual settings by
 * label"). The query travels through context: a `SettingRow` that does not match renders nothing,
 * a `Section` whose title matches shows all its rows, and CSS hides sections left empty.
 */
import { createContext, useContext } from 'react';

export interface SettingsSearch {
  /** Normalised query; '' = no search. */
  query: string;
  /** The enclosing section's title matched: show every row in it. */
  sectionMatched: boolean;
}

export const SettingsSearchContext = createContext<SettingsSearch>({
  query: '',
  sectionMatched: false,
});

export function useSettingsSearch(): SettingsSearch {
  return useContext(SettingsSearchContext);
}

/** Lower case, `ё` → `е`, collapsed spaces. */
export function normalizeSearch(text: string): string {
  return text.toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

/** Every word of the (normalised) query appears in one of the texts. */
export function matchesSearch(query: string, ...texts: (string | undefined)[]): boolean {
  if (!query) return true;
  const haystack = normalizeSearch(texts.filter(Boolean).join(' '));
  return query.split(' ').every((word) => haystack.includes(word));
}
