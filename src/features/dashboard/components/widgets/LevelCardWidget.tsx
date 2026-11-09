import { Link } from '@tanstack/react-router';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormatters } from '@/ui/useFormatters';
import { XPBar } from '@/ui/XPBar';
import { useProgress } from '../../../gamification/hooks';
import { ProfileAvatar } from '../../../profile/components/ProfileAvatar';
import { useCosmeticName, useProfile } from '../../../profile/hooks';
import { useXpDays } from '../../hooks';
import { WidgetLoading } from './parts';

/** Avatar, level, the XP bar, the title, and the XP earned today and this week. */
export function LevelCardWidget(): ReactElement {
  const { t } = useTranslation(['dashboard', 'gamification', 'common']);
  const f = useFormatters();
  const profile = useProfile();
  const progress = useProgress();
  const week = useXpDays(7);
  const cosmeticName = useCosmeticName();
  if (!progress || !profile) return <WidgetLoading />;

  const { level } = progress;
  const name = profile.displayName.trim() ? profile.displayName : t('common:player');
  const title = profile.titleId ? cosmeticName(profile.titleId) : '';
  const weekXp = week?.reduce((sum, day) => sum + day.xp, 0) ?? 0;

  return (
    <div className="flex items-center gap-4">
      <Link to="/profile" aria-label={t('dashboard:level_card.open_profile')}>
        <ProfileAvatar size={96} />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="tabular text-[24px] leading-none text-text">
            {t('gamification:level_short', { level: level.level })}
          </span>
          <span className="truncate text-[13px] text-text-muted">
            {title ? `${name} · ${title}` : name}
          </span>
        </div>
        <XPBar
          className="mt-2.5"
          value={level.xpForNext > 0 ? level.xpIntoLevel / level.xpForNext : 0}
          label={t('gamification:xp_bar_label')}
        />
        <div className="tabular mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] text-text-muted">
          <span>
            {t('gamification:xp_progress', {
              current: f.number(level.xpIntoLevel),
              total: f.number(level.xpForNext),
            })}
          </span>
          <span>{t('dashboard:level_card.today', { xp: f.number(progress.xpToday) })}</span>
          <span>{t('dashboard:level_card.week', { xp: f.number(weekXp) })}</span>
        </div>
      </div>
    </div>
  );
}
