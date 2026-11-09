import { EllipsisVertical, Pin, PinOff } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { isConcealed, type Achievement } from '@/domain/achievements/types';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from '@/ui/DropdownMenu';
import { useFormatters } from '@/ui/useFormatters';
import { useAchievementText } from '../hooks';
import { RarityIcon } from './RarityIcon';

interface AchievementCardProps {
  achievement: Achievement;
  pinned: boolean;
  onTogglePin: () => void;
  onMarkAchieved: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * One gallery card: icon in a rarity ring, title, description, rarity and either the unlock date
 * or a progress bar. A hidden achievement is "???" and shows no progress until it is unlocked.
 */
export function AchievementCard({
  achievement,
  pinned,
  onTogglePin,
  onMarkAchieved,
  onEdit,
  onDelete,
}: AchievementCardProps): ReactElement {
  const { t } = useTranslation('achievements');
  const f = useFormatters();
  const text = useAchievementText();
  const unlocked = achievement.unlockedAt !== null;
  const concealed = isConcealed(achievement);
  const isManual = achievement.criteria.type === 'manual';
  const editable = achievement.source !== 'builtin';

  const title = concealed ? t('card.hidden_title') : text.title(achievement);
  const description = concealed ? t('card.hidden_description') : text.description(achievement);

  const target = achievement.progressTarget;
  const current = achievement.progressCurrent;
  const showProgress = !unlocked && !concealed && !isManual && target !== null && current !== null;
  const ratio = showProgress && target > 0 ? Math.min(1, current / target) : 0;
  const isGroup = achievement.criteria.type === 'all' || achievement.criteria.type === 'any';

  return (
    <article
      aria-label={title}
      data-unlocked={unlocked}
      className={cn(
        'flex flex-col gap-3 rounded-lg border border-border bg-bg-elevated p-4',
        !unlocked && 'text-text-muted',
      )}
    >
      <div className="flex items-start gap-3">
        <RarityIcon
          icon={concealed ? 'sparkles' : achievement.icon}
          rarity={achievement.rarity}
          dimmed={!unlocked}
        />
        <div className="min-w-0 flex-1">
          <h3 className={cn('truncate text-[14px]', unlocked ? 'text-text' : 'text-text-muted')}>
            {title}
          </h3>
          <p className="mt-0.5 line-clamp-3 text-[12px] text-text-muted">{description}</p>
        </div>
        <MenuRoot>
          <MenuTrigger asChild>
            <IconButton
              label={t('card.menu')}
              size="sm"
              noTooltip
              icon={<EllipsisVertical size={16} strokeWidth={1.75} />}
            />
          </MenuTrigger>
          <MenuContent>
            {unlocked ? (
              <MenuItem
                icon={pinned ? <PinOff size={14} /> : <Pin size={14} />}
                onSelect={onTogglePin}
              >
                {pinned ? t('card.unpin') : t('card.pin')}
              </MenuItem>
            ) : null}
            {editable ? <MenuItem onSelect={onEdit}>{t('card.edit')}</MenuItem> : null}
            {editable ? (
              <MenuItem tone="danger" onSelect={onDelete}>
                {t('card.delete')}
              </MenuItem>
            ) : null}
            {!unlocked && !editable ? (
              <MenuItem disabled onSelect={() => undefined}>
                {t('card.manual')}
              </MenuItem>
            ) : null}
          </MenuContent>
        </MenuRoot>
      </div>

      <div className="mt-auto flex flex-col gap-2">
        {showProgress ? (
          <div className="flex items-center gap-2">
            <div
              role="progressbar"
              aria-label={title}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(ratio * 100)}
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg-sunken"
            >
              <div
                className="h-full rounded-full"
                style={{
                  width: `${(ratio * 100).toFixed(1)}%`,
                  background: `var(--rarity-${achievement.rarity})`,
                }}
              />
            </div>
            <span className="tabular text-[11px] text-text-muted">
              {isGroup
                ? t('card.progress_percent', { percent: Math.round(ratio * 100) })
                : t('card.progress', {
                    current: f.number(Math.floor(current)),
                    target: f.number(target),
                  })}
            </span>
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span style={{ color: `var(--rarity-${achievement.rarity})` }}>
            {t(`rarity.${achievement.rarity}`)}
          </span>
          {unlocked ? (
            <span className="flex items-center gap-1.5 text-text-faint">
              {pinned ? (
                <span className="flex items-center gap-1 text-accent">
                  <Pin size={11} strokeWidth={1.75} aria-hidden="true" />
                  {t('card.pinned')}
                </span>
              ) : null}
              {achievement.unlockedAt
                ? t('card.unlocked_on', { date: f.timestampDate(achievement.unlockedAt) })
                : null}
            </span>
          ) : isManual && !concealed ? (
            <Button size="sm" variant="secondary" onClick={onMarkAchieved}>
              {t('card.mark_achieved')}
            </Button>
          ) : null}
        </div>
      </div>
    </article>
  );
}
