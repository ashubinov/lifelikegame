import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { useFormatters } from '@/ui/useFormatters';
import { useProgress } from '../../../gamification/hooks';
import { useProfile } from '../../../profile/hooks';
import { WidgetLoading } from './parts';

/** Freeze tokens a player can hold (docs/04-gamification.md §4.3). */
const MAX_FREEZES = 3;

/** The global streak: current length, the record, and the freezes in stock. */
export function StreakWidget(): ReactElement {
  const { t } = useTranslation(['dashboard', 'gamification']);
  const f = useFormatters();
  const progress = useProgress();
  const profile = useProfile();
  if (!progress || !profile) return <WidgetLoading />;

  const { streak } = progress;
  const best = Math.max(streak.best, profile.bestStreak);
  const status = streak.activeToday
    ? t('dashboard:streak.counted')
    : streak.current > 0
      ? t('dashboard:streak.keep')
      : t('dashboard:streak.start');

  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <div className="flex items-baseline gap-2">
          <span className="tabular text-[32px] leading-none text-text">
            {f.number(streak.current)}
          </span>
          <span className="text-[13px] text-text-muted">
            {t('dashboard:streak.unit', { count: streak.current })}
          </span>
        </div>
        <p className="mt-1.5 text-[12px] text-text-muted">{status}</p>
      </div>
      <dl className="shrink-0 space-y-1.5 text-right text-[12px]">
        <div>
          <dt className="text-text-faint">{t('dashboard:streak.best')}</dt>
          <dd className="tabular text-text">{f.number(best)}</dd>
        </div>
        <div>
          <dt className="text-text-faint">{t('dashboard:streak.freezes')}</dt>
          <dd
            className="flex items-center justify-end gap-1"
            aria-label={t('dashboard:streak.freezes_count', {
              count: profile.freezeTokens,
              max: MAX_FREEZES,
            })}
          >
            {Array.from({ length: MAX_FREEZES }, (_, index) => (
              <span
                key={index}
                className={cn(
                  'size-2 rounded-full border',
                  index < profile.freezeTokens ? 'border-info bg-info' : 'border-border-strong',
                )}
              />
            ))}
          </dd>
        </div>
      </dl>
    </div>
  );
}
