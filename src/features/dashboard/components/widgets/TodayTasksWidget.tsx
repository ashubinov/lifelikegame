import { Link } from '@tanstack/react-router';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { NativeSelect } from '@/ui/Input';
import { Switch } from '@/ui/Switch';
import { TaskList } from '../../../tasks/components/TaskList';
import { useTodayView } from '../../../tasks/hooks';
import { useToday } from '../../../tasks/useToday';
import { useWidgetSettings } from '../../hooks';
import { SettingsRow, WidgetEmpty, WidgetLoading } from './parts';

/** The next few tasks for today (overdue ones first), checkable right here. */
export function TodayTasksWidget(): ReactElement {
  const { t } = useTranslation('dashboard');
  const today = useToday();
  const view = useTodayView();
  const [settings] = useWidgetSettings('today_tasks');
  if (!view) return <WidgetLoading />;

  const open = [...(settings.include_overdue ? view.overdue : []), ...view.today];
  if (open.length === 0) {
    return (
      <WidgetEmpty
        text={view.doneToday.length > 0 ? t('today_tasks.all_done') : t('today_tasks.empty')}
      >
        <Link to="/today" className="text-[13px] text-accent hover:underline">
          {t('today_tasks.open')}
        </Link>
      </WidgetEmpty>
    );
  }
  const shown = open.slice(0, settings.limit);
  const more = open.length - shown.length;
  return (
    <div>
      <TaskList
        aria-label={t('widgets.today_tasks.title')}
        tasks={shown}
        today={today}
        showDate={settings.include_overdue && view.overdue.length > 0}
        showGoal={false}
        sortable={false}
      />
      {more > 0 ? (
        <Link
          to="/today"
          className="mt-1 block px-2 py-1 text-[12px] text-text-muted hover:text-accent"
        >
          {t('today_tasks.more', { count: more })}
        </Link>
      ) : null}
    </div>
  );
}

export function TodayTasksSettings(): ReactElement {
  const { t } = useTranslation('dashboard');
  const [settings, update] = useWidgetSettings('today_tasks');
  return (
    <div>
      <SettingsRow label={t('today_tasks.settings.limit')}>
        <NativeSelect
          aria-label={t('today_tasks.settings.limit')}
          value={settings.limit}
          onChange={(event) => {
            update({ limit: Number(event.target.value) });
          }}
        >
          {[5, 6, 7, 8, 9, 10].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </NativeSelect>
      </SettingsRow>
      <SettingsRow label={t('today_tasks.settings.include_overdue')}>
        <Switch
          aria-label={t('today_tasks.settings.include_overdue')}
          checked={settings.include_overdue}
          onCheckedChange={(checked) => {
            update({ include_overdue: checked });
          }}
        />
      </SettingsRow>
    </div>
  );
}
