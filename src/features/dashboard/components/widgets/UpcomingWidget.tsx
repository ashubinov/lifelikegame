import { Link } from '@tanstack/react-router';
import { Flag, ListChecks, Target, type LucideIcon } from 'lucide-react';
import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { buildUpcoming, type UpcomingItem, type UpcomingKind } from '@/domain/dashboard/upcoming';
import { Chip } from '@/ui/Chip';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useFormatters } from '@/ui/useFormatters';
import { useGoalsSnapshot } from '../../../goals/hooks';
import { useTasksOverview } from '../../../tasks/hooks';
import { useToday } from '../../../tasks/useToday';
import { useWidgetSettings } from '../../hooks';
import { SettingsRow, WidgetEmpty, WidgetLoading } from './parts';

const ICONS: Record<UpcomingKind, LucideIcon> = { task: ListChecks, milestone: Flag, goal: Target };

function Row({ item, today }: { item: UpcomingItem; today: string }): ReactElement {
  const { t } = useTranslation('dashboard');
  const f = useFormatters();
  const Icon = ICONS[item.kind];
  const soon = item.date <= today;
  const body = (
    <>
      <Icon size={15} strokeWidth={1.75} className="shrink-0 text-text-faint" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] text-text">{item.title}</span>
        <span className="block truncate text-[12px] text-text-faint">
          {t(`upcoming.kind.${item.kind}`)}
          {item.goalTitle ? ` · ${item.goalTitle}` : ''}
        </span>
      </span>
      <Chip tone={soon ? 'danger' : 'neutral'}>{f.relativeDay(item.date, today)}</Chip>
    </>
  );
  const className = 'flex items-center gap-3 rounded-md px-1 py-1.5 hover:bg-bg-hover';
  return item.goalId ? (
    <Link to="/goals/$goalId" params={{ goalId: item.goalId }} className={className}>
      {body}
    </Link>
  ) : (
    <Link to="/today/upcoming" className={className}>
      {body}
    </Link>
  );
}

/** Deadlines, milestones and goal target dates in the next N days. */
export function UpcomingWidget(): ReactElement {
  const { t } = useTranslation('dashboard');
  const today = useToday();
  const overview = useTasksOverview();
  const goals = useGoalsSnapshot();
  const [settings] = useWidgetSettings('upcoming');
  const items = useMemo(
    () =>
      overview && goals
        ? buildUpcoming(
            { tasks: overview.open, goals: goals.goals, milestones: goals.milestones },
            today,
            settings.days,
          )
        : undefined,
    [overview, goals, today, settings.days],
  );
  if (!items) return <WidgetLoading />;
  if (items.length === 0) {
    return <WidgetEmpty text={t('upcoming.empty', { count: settings.days })} />;
  }
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((item) => (
        <li key={`${item.kind}-${item.id}`}>
          <Row item={item} today={today} />
        </li>
      ))}
    </ul>
  );
}

export function UpcomingSettings(): ReactElement {
  const { t } = useTranslation('dashboard');
  const [settings, update] = useWidgetSettings('upcoming');
  return (
    <SettingsRow label={t('upcoming.settings.days')}>
      <SegmentedControl
        aria-label={t('upcoming.settings.days')}
        value={String(settings.days)}
        onValueChange={(value) => {
          update({ days: Number(value) as 7 | 14 | 30 });
        }}
        options={[7, 14, 30].map((n) => ({ value: String(n), label: String(n) }))}
      />
    </SettingsRow>
  );
}
