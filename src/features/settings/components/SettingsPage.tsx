import { useRouterState } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { TextInput } from '@/ui/Input';
import { AboutSettings } from './AboutSettings';
import { AiSettings } from './AiSettings';
import { AppearanceSettings } from './AppearanceSettings';
import { CalendarSettings } from './CalendarSettings';
import { DashboardSettings } from './DashboardSettings';
import { DataSettings } from './DataSettings';
import { FocusSettings } from './FocusSettings';
import { GamificationSettings } from './GamificationSettings';
import { GeneralSettings } from './GeneralSettings';
import { GoalsSettings } from './GoalsSettings';
import { HabitsSettings } from './HabitsSettings';
import { HotkeysSettings } from './HotkeysSettings';
import { LayoutSettings } from './LayoutSettings';
import { NotesSettings } from './NotesSettings';
import { NotificationsSettings } from './NotificationsSettings';
import { PrivacySettings } from './PrivacySettings';
import { ReviewsSettings } from './ReviewsSettings';
import { normalizeSearch, SettingsSearchContext } from './search';
import { SkillsSettings } from './SkillsSettings';
import { TasksSettings } from './TasksSettings';

/** The page's sections, in order: the left list and the anchors come from this. */
const SECTIONS: readonly { id: string; render: () => ReactNode }[] = [
  { id: 'general', render: () => <GeneralSettings /> },
  { id: 'appearance', render: () => <AppearanceSettings /> },
  { id: 'layout', render: () => <LayoutSettings /> },
  { id: 'tasks', render: () => <TasksSettings /> },
  { id: 'goals', render: () => <GoalsSettings /> },
  { id: 'habits', render: () => <HabitsSettings /> },
  { id: 'skills', render: () => <SkillsSettings /> },
  { id: 'calendar', render: () => <CalendarSettings /> },
  { id: 'dashboard', render: () => <DashboardSettings /> },
  { id: 'notes', render: () => <NotesSettings /> },
  { id: 'reviews', render: () => <ReviewsSettings /> },
  { id: 'focus', render: () => <FocusSettings /> },
  { id: 'notifications', render: () => <NotificationsSettings /> },
  { id: 'hotkeys', render: () => <HotkeysSettings /> },
  { id: 'gamification', render: () => <GamificationSettings /> },
  { id: 'ai', render: () => <AiSettings /> },
  { id: 'privacy', render: () => <PrivacySettings /> },
  { id: 'data', render: () => <DataSettings /> },
  { id: 'about', render: () => <AboutSettings /> },
];

type SectionId = (typeof SECTIONS)[number]['id'];

const anchorId = (id: string): string => `settings-section-${id}`;

/** Highlights the section at the top of the scroll area. */
function useActiveSection(ids: readonly string[]): [string, (id: string) => void] {
  const [active, setActive] = useState(ids[0] ?? '');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        const id = visible?.target.getAttribute('data-section-id');
        if (id) setActive(id);
      },
      { rootMargin: '0px 0px -70% 0px' },
    );
    for (const id of ids) {
      const node = document.getElementById(anchorId(id));
      if (node) observer.observe(node);
    }
    return () => {
      observer.disconnect();
    };
  }, [ids]);
  return [active, setActive];
}

const SECTION_IDS = SECTIONS.map((section) => section.id);

/**
 * Settings (docs/features/settings.md): a list of sections on the left, a search box that filters
 * individual settings by label, and every section below. Changes apply live.
 */
export function SettingsPage(): ReactElement {
  const { t } = useTranslation('settings');
  const hash = useRouterState({ select: (state) => state.location.hash });
  const [query, setQuery] = useState('');
  const [active, setActive] = useActiveSection(SECTION_IDS);
  const searchInput = useRef<HTMLInputElement>(null);
  const normalized = normalizeSearch(query);

  // `/settings#ai` (from the AI panel and the onboarding step) and `#data`, `#privacy`… scroll
  // to that block.
  useEffect(() => {
    if (!hash) return;
    const frame = requestAnimationFrame(() => {
      const target =
        document.getElementById(hash === 'ai' ? 'settings-ai' : anchorId(hash)) ??
        document.getElementById(anchorId(hash));
      target?.scrollIntoView({ block: 'start' });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [hash]);

  const jump = (id: SectionId): void => {
    if (query) setQuery('');
    setActive(id);
    requestAnimationFrame(() => {
      document.getElementById(anchorId(id))?.scrollIntoView({ block: 'start' });
    });
  };

  return (
    <div className="grid grid-cols-[168px_minmax(0,1fr)] gap-8">
      <nav
        aria-label={t('nav_label')}
        className="sticky top-0 flex max-h-[calc(100vh-6rem)] flex-col gap-0.5 self-start overflow-y-auto pt-12"
      >
        {SECTIONS.map(({ id }) => (
          <button
            key={id}
            type="button"
            aria-current={active === id && !query ? 'true' : undefined}
            onClick={() => {
              jump(id);
            }}
            className={cn(
              'rounded-md px-2.5 py-1 text-left text-[13px] text-text-muted transition-colors duration-(--motion-fast)',
              'hover:bg-bg-hover hover:text-text',
              active === id && !query && 'bg-bg-active text-text',
            )}
          >
            {t(`sections.${id}` as 'sections.general')}
          </button>
        ))}
      </nav>

      <div data-settings-root="" {...(normalized ? { 'data-searching': '' } : {})}>
        <div className="mb-6 flex items-center justify-between gap-4">
          <h1 className="text-[24px] text-text">{t('title')}</h1>
          <label className="relative w-64">
            <Search
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-faint"
            />
            <TextInput
              ref={searchInput}
              type="search"
              aria-label={t('search.label')}
              placeholder={t('search.placeholder')}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setQuery('');
              }}
              className="pl-8"
            />
          </label>
        </div>

        <SettingsSearchContext.Provider value={{ query: normalized, sectionMatched: false }}>
          {SECTIONS.map(({ id, render }) => (
            <div key={id} id={anchorId(id)} data-section-id={id} className="scroll-mt-4">
              {render()}
            </div>
          ))}
        </SettingsSearchContext.Provider>

        <p data-settings-empty="" className="py-12 text-center text-[13px] text-text-muted">
          {t('search.empty', { query })}
        </p>
      </div>
    </div>
  );
}
