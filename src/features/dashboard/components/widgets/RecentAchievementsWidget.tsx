import { Link } from '@tanstack/react-router';
import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { Achievement } from '@/domain/achievements/types';
import { useFormatters } from '@/ui/useFormatters';
import { RarityIcon } from '../../../achievements/components/RarityIcon';
import { useAchievementText, useAchievements } from '../../../achievements/hooks';
import { WidgetEmpty, WidgetLoading } from './parts';

const RECENT_COUNT = 3;

function ratio(achievement: Achievement): number {
  const { progressCurrent, progressTarget } = achievement;
  return progressTarget && progressTarget > 0 ? (progressCurrent ?? 0) / progressTarget : 0;
}

/** The last three unlocked achievements and the one that is closest to unlocking. */
export function RecentAchievementsWidget(): ReactElement {
  const { t } = useTranslation('dashboard');
  const f = useFormatters();
  const text = useAchievementText();
  const achievements = useAchievements();

  const view = useMemo(() => {
    if (!achievements) return undefined;
    const recent = achievements
      .filter((a) => a.unlockedAt !== null)
      .sort((a, b) => (b.unlockedAt ?? '').localeCompare(a.unlockedAt ?? ''))
      .slice(0, RECENT_COUNT);
    // A hidden achievement stays a secret until it is earned.
    const closest = achievements
      .filter((a) => a.unlockedAt === null && !a.hidden && ratio(a) > 0 && ratio(a) < 1)
      .sort((a, b) => ratio(b) - ratio(a))[0];
    return { recent, closest };
  }, [achievements]);

  if (!view) return <WidgetLoading />;
  if (view.recent.length === 0 && !view.closest) {
    return (
      <WidgetEmpty text={t('recent_achievements.empty')}>
        <Link to="/achievements" className="text-[13px] text-accent hover:underline">
          {t('recent_achievements.open')}
        </Link>
      </WidgetEmpty>
    );
  }
  return (
    <div className="space-y-3">
      {view.recent.length > 0 ? (
        <ul aria-label={t('recent_achievements.recent')}>
          {view.recent.map((a) => (
            <li key={a.id}>
              <Link
                to="/achievements"
                className="flex items-center gap-3 rounded-md px-1 py-1.5 hover:bg-bg-hover"
              >
                <RarityIcon icon={a.icon} rarity={a.rarity} size={34} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] text-text">{text.title(a)}</span>
                  <span className="block text-[12px] text-text-faint">
                    {a.unlockedAt ? f.timestampDate(a.unlockedAt) : ''}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {view.closest ? (
        <section aria-label={t('recent_achievements.closest')}>
          <h3 className="mb-1 px-1 text-[12px] text-text-faint">
            {t('recent_achievements.closest')}
          </h3>
          <Link
            to="/achievements"
            className="flex items-center gap-3 rounded-md px-1 py-1.5 hover:bg-bg-hover"
          >
            <RarityIcon icon={view.closest.icon} rarity={view.closest.rarity} size={34} dimmed />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] text-text">
                {text.title(view.closest)}
              </span>
              <span className="tabular block text-[12px] text-text-faint">
                {f.number(Math.round(view.closest.progressCurrent ?? 0))} /{' '}
                {f.number(Math.round(view.closest.progressTarget ?? 0))}
              </span>
            </span>
          </Link>
        </section>
      ) : null}
    </div>
  );
}
