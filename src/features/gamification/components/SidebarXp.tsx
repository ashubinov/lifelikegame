import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { Avatar } from '@/ui/Avatar';
import { Tooltip } from '@/ui/Tooltip';
import { useFormatters } from '@/ui/useFormatters';
import { XPBar } from '@/ui/XPBar';
import { useProfile } from '../../profile/hooks';
import { useProgress } from '../hooks';

interface SidebarXpProps {
  collapsed: boolean;
}

/**
 * The sidebar footer: avatar, name, "Lv N" and the slim XP bar. The exact numbers
 * ("1 240 / 2 000 XP") show on hover (design system §5).
 */
export function SidebarXp({ collapsed }: SidebarXpProps): ReactElement {
  const { t } = useTranslation(['gamification', 'common']);
  const f = useFormatters();
  const profile = useProfile();
  const progress = useProgress();

  const name = profile?.displayName.trim() ? profile.displayName : t('common:player');
  const level = progress?.level;
  const detail = level
    ? t('gamification:xp_progress', {
        current: f.number(level.xpIntoLevel),
        total: f.number(level.xpForNext),
      })
    : undefined;

  return (
    <Tooltip
      side="right"
      content={
        level ? (
          <span className="tabular">
            {t('gamification:level', { level: level.level })} · {detail}
          </span>
        ) : null
      }
    >
      <div className={cn('flex flex-col gap-2 px-1', collapsed && 'items-center px-0')}>
        <div className={cn('flex items-center gap-2.5', collapsed && 'flex-col gap-1.5')}>
          <Avatar name={profile?.displayName ?? ''} size={32} />
          {collapsed ? (
            level ? (
              <span className="tabular text-[11px] text-text-muted">{level.level}</span>
            ) : null
          ) : (
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] text-text">{name}</div>
              {level ? (
                <div className="tabular text-[12px] text-text-muted">
                  {t('gamification:level_short', { level: level.level })}
                </div>
              ) : null}
            </div>
          )}
        </div>
        <XPBar
          value={level?.progress01 ?? 0}
          label={t('gamification:xp_bar_label')}
          className={collapsed ? 'w-8' : undefined}
        />
      </div>
    </Tooltip>
  );
}
