import { Plus, Sparkles } from 'lucide-react';
import { useMemo, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_GALLERY_FILTER,
  GALLERY_TABS,
  galleryStats,
  matchesFilter,
  sortGallery,
  type GalleryFilter,
  type GalleryTab,
} from '@/domain/achievements/gallery';
import {
  ACHIEVEMENT_CATEGORIES,
  RARITIES,
  ACHIEVEMENT_SOURCES,
  type Achievement,
} from '@/domain/achievements/types';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { NativeSelect } from '@/ui/Input';
import { TabBar } from '@/ui/TabBar';
import { Tooltip } from '@/ui/Tooltip';
import { useGoalsSnapshot } from '../../goals/hooks';
import { useProfile } from '../../profile/hooks';
import { useSkillsSnapshot } from '../../skills/hooks';
import { achievementActions } from '../actions';
import { useAchievements, useAchievementText } from '../hooks';
import { AchievementCard } from './AchievementCard';
import { AchievementEditor } from './AchievementEditor';

/** The achievements gallery (docs/features/achievements.md "Gallery page"). */
export function AchievementsPage(): ReactElement {
  const { t } = useTranslation('achievements');
  const text = useAchievementText();
  const achievements = useAchievements();
  const profile = useProfile();
  const goals = useGoalsSnapshot();
  const skills = useSkillsSnapshot();
  const [filter, setFilter] = useState<GalleryFilter>(DEFAULT_GALLERY_FILTER);
  const [editing, setEditing] = useState<Achievement | null | undefined>(undefined);

  const all = useMemo(() => achievements ?? [], [achievements]);
  const stats = useMemo(() => galleryStats(all), [all]);
  const visible = useMemo(
    () => sortGallery(all.filter((a) => matchesFilter(a, filter))),
    [all, filter],
  );
  const pinned = new Set(profile?.showcaseAchievementIds ?? []);

  const patch = (change: Partial<GalleryFilter>): void => {
    setFilter((current) => ({ ...current, ...change }));
  };

  // Only goals and skills that some achievement is linked to are worth offering as a filter.
  const linkOptions = useMemo(() => {
    const goalIds = new Set(all.map((a) => a.goalId).filter((id): id is string => id !== null));
    const skillIds = new Set(all.map((a) => a.skillId).filter((id): id is string => id !== null));
    return [
      ...(goals?.goals ?? [])
        .filter((g) => goalIds.has(g.id))
        .map((g) => ({ value: `goal:${g.id}`, label: g.title })),
      ...(skills?.skills ?? [])
        .filter((s) => skillIds.has(s.id))
        .map((s) => ({ value: `skill:${s.id}`, label: s.name })),
    ];
  }, [all, goals, skills]);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[24px] text-text">{t('title')}</h1>
          <p className="tabular mt-1 flex flex-wrap gap-x-4 text-[13px] text-text-muted">
            <span>{t('header.unlocked', { unlocked: stats.unlocked, total: stats.total })}</span>
            <span>{t('header.completion', { percent: stats.percent })}</span>
            <span>
              {stats.rarest
                ? t('header.rarest', { title: text.title(stats.rarest) })
                : t('header.rarest_none')}
            </span>
          </p>
        </div>
        <div className="flex gap-2">
          <Tooltip content={t('ai_soon')}>
            <span>
              <Button disabled>
                <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
                {t('ai_suggest')}
              </Button>
            </span>
          </Tooltip>
          <Button
            variant="primary"
            onClick={() => {
              setEditing(null);
            }}
          >
            <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('new')}
          </Button>
        </div>
      </div>

      <TabBar<GalleryTab>
        aria-label={t('title')}
        idPrefix="ach"
        value={filter.tab}
        onValueChange={(tab) => {
          patch({ tab });
        }}
        tabs={GALLERY_TABS.map((tab) => ({ value: tab, label: t(`tabs.${tab}`) }))}
        className="mb-4"
      />

      <div className="mb-4 flex flex-wrap gap-2" role="search">
        <NativeSelect
          aria-label={t('filters.category')}
          value={filter.category}
          onChange={(event) => {
            patch({ category: event.target.value as GalleryFilter['category'] });
          }}
        >
          <option value="all">{t('filters.all_categories')}</option>
          {ACHIEVEMENT_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {t(`category.${category}`)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label={t('filters.rarity')}
          value={filter.rarity}
          onChange={(event) => {
            patch({ rarity: event.target.value as GalleryFilter['rarity'] });
          }}
        >
          <option value="all">{t('filters.all_rarities')}</option>
          {RARITIES.map((rarity) => (
            <option key={rarity} value={rarity}>
              {t(`rarity.${rarity}`)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label={t('filters.source')}
          value={filter.source}
          onChange={(event) => {
            patch({ source: event.target.value as GalleryFilter['source'] });
          }}
        >
          <option value="all">{t('filters.all_sources')}</option>
          {ACHIEVEMENT_SOURCES.map((source) => (
            <option key={source} value={source}>
              {t(`source.${source}`)}
            </option>
          ))}
        </NativeSelect>
        {linkOptions.length > 0 ? (
          <NativeSelect
            aria-label={t('filters.link')}
            value={filter.link}
            onChange={(event) => {
              patch({ link: event.target.value });
            }}
          >
            <option value="all">{t('filters.any_link')}</option>
            {linkOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect>
        ) : null}
      </div>

      <div role="tabpanel" id={`ach-panel-${filter.tab}`} aria-labelledby={`ach-tab-${filter.tab}`}>
        {visible.length === 0 ? (
          <EmptyState title={all.length === 0 ? t('empty.none') : t('empty.filtered')} />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            {visible.map((achievement) => (
              <AchievementCard
                key={achievement.id}
                achievement={achievement}
                pinned={pinned.has(achievement.id)}
                onTogglePin={() => {
                  void achievementActions.toggleShowcase(achievement.id);
                }}
                onMarkAchieved={() => {
                  void achievementActions.markAchieved(achievement.id);
                }}
                onEdit={() => {
                  setEditing(achievement);
                }}
                onDelete={() => {
                  void achievementActions.remove(achievement.id);
                }}
              />
            ))}
          </div>
        )}
      </div>

      <AchievementEditor
        editing={editing}
        onClose={() => {
          setEditing(undefined);
        }}
      />
    </div>
  );
}
