import { Link } from '@tanstack/react-router';
import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { GoalView } from '@/domain/goals/view';
import { NativeSelect } from '@/ui/Input';
import { ProgressRing } from '@/ui/ProgressRing';
import { useFormatters } from '@/ui/useFormatters';
import { PaceBadge } from '../../../goals/components/PaceBadge';
import { useGoalViews } from '../../../goals/hooks';
import { useWidgetSettings } from '../../hooks';
import { SettingsRow, WidgetEmpty, WidgetLoading } from './parts';

const PACE_RANK = { behind: 0, slightly_behind: 1, on_track: 2 } as const;

/** Goals that need attention first: higher priority, then the ones falling behind, then the nearest deadline. */
function byUrgency(a: GoalView, b: GoalView): number {
  const rankA = a.pace ? PACE_RANK[a.pace.status] : 3;
  const rankB = b.pace ? PACE_RANK[b.pace.status] : 3;
  return (
    b.goal.priority - a.goal.priority ||
    rankA - rankB ||
    (a.daysLeft ?? Number.MAX_SAFE_INTEGER) - (b.daysLeft ?? Number.MAX_SAFE_INTEGER)
  );
}

/** Up to five active goals with a progress ring and the pace. */
export function ActiveGoalsWidget(): ReactElement {
  const { t } = useTranslation(['dashboard', 'goals']);
  const f = useFormatters();
  const views = useGoalViews();
  const [settings] = useWidgetSettings('active_goals');
  const goals = useMemo(
    () =>
      views
        ?.filter((view) => view.goal.status === 'active')
        .sort(byUrgency)
        .slice(0, settings.limit),
    [views, settings.limit],
  );
  if (!goals) return <WidgetLoading />;
  if (goals.length === 0) {
    return (
      <WidgetEmpty text={t('dashboard:active_goals.empty')}>
        <Link to="/goals" className="text-[13px] text-accent hover:underline">
          {t('dashboard:active_goals.open')}
        </Link>
      </WidgetEmpty>
    );
  }
  return (
    <ul className="flex flex-col gap-1">
      {goals.map((view) => {
        const percent = Math.round(view.progress * 100);
        return (
          <li key={view.goal.id}>
            <Link
              to="/goals/$goalId"
              params={{ goalId: view.goal.id }}
              className="flex items-center gap-3 rounded-md px-1 py-1.5 hover:bg-bg-hover"
            >
              <ProgressRing
                value={view.progress}
                size={38}
                stroke={3}
                label={t('dashboard:active_goals.progress', { title: view.goal.title })}
              >
                <span className="tabular text-[10px] text-text-muted">{percent}</span>
              </ProgressRing>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] text-text">{view.goal.title}</span>
                {view.daysLeft !== null ? (
                  <span className="tabular block text-[12px] text-text-faint">
                    {view.daysLeft > 0
                      ? t('goals:card.days_left', { count: view.daysLeft })
                      : view.daysLeft === 0
                        ? t('goals:card.due_today')
                        : t('goals:card.days_overdue', { count: -view.daysLeft })}
                  </span>
                ) : (
                  <span className="block text-[12px] text-text-faint">
                    {f.number(view.tasks.done)} / {f.number(view.tasks.total)}{' '}
                    {t('dashboard:active_goals.tasks')}
                  </span>
                )}
              </span>
              {view.pace ? <PaceBadge pace={view.pace} /> : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function ActiveGoalsSettings(): ReactElement {
  const { t } = useTranslation('dashboard');
  const [settings, update] = useWidgetSettings('active_goals');
  return (
    <SettingsRow label={t('active_goals.settings.limit')}>
      <NativeSelect
        aria-label={t('active_goals.settings.limit')}
        value={settings.limit}
        onChange={(event) => {
          update({ limit: Number(event.target.value) });
        }}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </NativeSelect>
    </SettingsRow>
  );
}
