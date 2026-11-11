import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { matchesSearch, SettingsSearchContext, useSettingsSearch } from './search';

/**
 * A titled group of settings rows. While searching, a section whose title does not match keeps
 * only its matching rows (other blocks inside it hide) and disappears when none match.
 */
export function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
  const search = useSettingsSearch();
  const sectionMatched = search.query !== '' && matchesSearch(search.query, title);
  const filtering = search.query !== '' && !sectionMatched;
  return (
    <SettingsSearchContext.Provider value={{ query: search.query, sectionMatched }}>
      <section
        className="mb-8"
        data-settings-section=""
        // A matching title keeps the section visible even if it has no rows (custom blocks).
        {...(sectionMatched ? { 'data-title-match': '' } : {})}
      >
        <h2 className="mb-1 text-[16px] text-text">{title}</h2>
        <div
          className={cn(
            'rounded-lg border border-border bg-bg-elevated px-4',
            filtering && '[&>*:not([data-setting-row])]:hidden',
          )}
        >
          {children}
          {/* Keeps a title-matched section visible through the "no rows" CSS rule. */}
          {sectionMatched ? <span data-setting-row="" hidden /> : null}
        </div>
      </section>
    </SettingsSearchContext.Provider>
  );
}
