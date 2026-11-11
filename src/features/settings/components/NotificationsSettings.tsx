import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { setSetting } from '../actions';
import { useSetting } from '../hooks';
import { NumberSetting, SwitchSetting, TimeSetting } from './controls';
import { reportFailure } from './reportFailure';
import { Section } from './Section';
import { SettingRow } from './SettingRow';

/** Settings → Уведомления (docs/features/notifications-tray-hotkeys.md "Notifications"). */
export function NotificationsSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const quiet = useSetting('notifications.quiet_hours_enabled');
  const paused = useSetting('notifications.paused_until');
  const taskOn = useSetting('notifications.task_reminder');
  const morningOn = useSetting('notifications.morning_plan');
  const p = 'notifications';
  // The page is re-opened to see a pause that ran out; a clock tick is not worth a timer here.
  const [mountedAt] = useState(() => Date.now());
  const pausedActive = paused !== null && Date.parse(paused) > mountedAt;

  return (
    <Section title={t('sections.notifications')}>
      {pausedActive ? (
        <SettingRow
          label={t(`${p}.paused.label`)}
          description={t(`${p}.paused.description`, {
            until: new Date(paused).toLocaleString(undefined, {
              hour: '2-digit',
              minute: '2-digit',
              day: 'numeric',
              month: 'short',
            }),
          })}
        >
          {() => (
            <Button
              size="sm"
              onClick={() => {
                setSetting('notifications.paused_until', null).catch(reportFailure('resume'));
              }}
            >
              {t(`${p}.paused.resume`)}
            </Button>
          )}
        </SettingRow>
      ) : null}
      <SwitchSetting
        setting="notifications.task_reminder"
        label={t(`${p}.task_reminder.label`)}
        description={t(`${p}.task_reminder.description`)}
      />
      {taskOn ? (
        <NumberSetting
          setting="notifications.task_lead_minutes"
          label={t(`${p}.task_lead.label`)}
          min={0}
          max={240}
          suffix={t(`${p}.minutes`)}
        />
      ) : null}
      <SwitchSetting
        setting="notifications.deadline_reminder"
        label={t(`${p}.deadline.label`)}
        description={t(`${p}.deadline.description`)}
      />
      <SwitchSetting
        setting="notifications.habit_reminder"
        label={t(`${p}.habit.label`)}
        description={t(`${p}.habit.description`)}
      />
      <SwitchSetting
        setting="notifications.morning_plan"
        label={t(`${p}.morning.label`)}
        description={t(`${p}.morning.description`)}
      />
      {morningOn ? (
        <TimeSetting setting="notifications.morning_time" label={t(`${p}.morning.time`)} />
      ) : null}
      <SwitchSetting
        setting="notifications.evening_review"
        label={t(`${p}.evening.label`)}
        description={t(`${p}.evening.description`)}
      />
      <SwitchSetting
        setting="notifications.weekly_review"
        label={t(`${p}.weekly.label`)}
        description={t(`${p}.weekly.description`)}
      />
      <SwitchSetting
        setting="notifications.streak_at_risk"
        label={t(`${p}.streak.label`)}
        description={t(`${p}.streak.description`)}
      />
      <SwitchSetting
        setting="notifications.celebrate_when_hidden"
        label={t(`${p}.celebrate.label`)}
        description={t(`${p}.celebrate.description`)}
      />
      <SwitchSetting
        setting="notifications.quiet_hours_enabled"
        label={t(`${p}.quiet.label`)}
        description={t(`${p}.quiet.description`)}
      />
      {quiet ? (
        <>
          <TimeSetting setting="notifications.quiet_start" label={t(`${p}.quiet.start`)} />
          <TimeSetting setting="notifications.quiet_end" label={t(`${p}.quiet.end`)} />
        </>
      ) : null}
    </Section>
  );
}
