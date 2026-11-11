import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { capacityOverflow } from '@/domain/tasks/views';
import type { TodayView } from '@/domain/tasks/views';
import type { LogicalDate } from '@/domain/time';
import { useNavigate } from '@tanstack/react-router';
import { NotebookPen, Sparkles } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { aiEntries } from '../../ai/entries';
import { ProgressRing } from '@/ui/ProgressRing';
import { useFormatters } from '@/ui/useFormatters';

interface TodayHeaderProps {
  today: LogicalDate;
  view: TodayView | undefined;
  xpToday: number;
  capacityMinutes: number;
}

/** "Суббота, 7 ноября" with the day's progress ring, XP and the planning-capacity hint. */
export function TodayHeader({
  today,
  view,
  xpToday,
  capacityMinutes,
}: TodayHeaderProps): ReactElement {
  const { t } = useTranslation('tasks');
  const f = useFormatters();
  const navigate = useNavigate();

  const done = view?.done ?? 0;
  const planned = view?.planned ?? 0;
  const plannedMinutes = view?.plannedMinutes ?? 0;
  const over = capacityOverflow(plannedMinutes, capacityMinutes) > 0;

  return (
    <header className="mb-5 flex items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 className="truncate text-[24px] text-text">{f.dayHeader(today)}</h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-text-muted">
          <span className="tabular">{t('today.xp_today', { xp: f.number(xpToday) })}</span>
          {plannedMinutes > 0 ? (
            <Chip
              tone={over ? 'warning' : 'neutral'}
              className="h-6 text-[12px]"
              title={
                over
                  ? t('today.capacity_over', {
                      planned: f.duration(plannedMinutes),
                      limit: f.duration(capacityMinutes),
                    })
                  : undefined
              }
            >
              {over
                ? t('today.capacity_over', {
                    planned: f.duration(plannedMinutes),
                    limit: f.duration(capacityMinutes),
                  })
                : t('today.capacity', {
                    planned: f.duration(plannedMinutes),
                    limit: f.duration(capacityMinutes),
                  })}
            </Chip>
          ) : null}
        </div>
      </div>
      <Button
        variant="ghost"
        className="ml-auto"
        onClick={() => {
          void navigate({
            to: '/journal/review/$type/$date',
            params: { type: 'daily', date: today },
          });
        }}
      >
        <NotebookPen size={14} strokeWidth={1.75} aria-hidden="true" />
        {t('today.review_day')}
      </Button>
      <Button
        variant="secondary"
        onClick={() => {
          void aiEntries.planDay();
        }}
      >
        <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
        {t('today.ai_plan')}
      </Button>
      <ProgressRing
        value={planned === 0 ? 0 : done / planned}
        size={52}
        stroke={3}
        tone={over ? 'warning' : 'accent'}
        label={t('today.progress_label')}
      >
        <span className="tabular text-[12px] text-text">
          {t('today.progress', { done, planned })}
        </span>
      </ProgressRing>
    </header>
  );
}
