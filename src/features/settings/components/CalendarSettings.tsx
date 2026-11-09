import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { CALENDAR_VIEWS, SLOT_MINUTES } from '@/domain/calendar/mapping';
import { NativeSelect, TextInput } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { useSettingBinding } from '../hooks';
import { Section } from './Section';
import { reportFailure } from './reportFailure';
import { SettingRow } from './SettingRow';

/** Settings → Calendar (docs/features/calendar.md "Settings"). */
export function CalendarSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const view = useSettingBinding('calendar.view');
  const startHour = useSettingBinding('calendar.visible_start_hour');
  const endHour = useSettingBinding('calendar.visible_end_hour');
  const slot = useSettingBinding('calendar.slot_minutes');
  const weekends = useSettingBinding('calendar.show_weekends');
  const completed = useSettingBinding('calendar.show_completed');
  const duration = useSettingBinding('calendar.default_duration_minutes');
  const habits = useSettingBinding('calendar.show_habits');
  const columnWidth = useSettingBinding('calendar.column_width');
  const unscheduled = useSettingBinding('calendar.show_unscheduled');

  const hourField = (
    binding: typeof startHour | typeof endHour,
    labelId: string,
    min: number,
    max: number,
    name: string,
  ): ReactElement => (
    <TextInput
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      aria-labelledby={labelId}
      key={binding.value}
      defaultValue={binding.value}
      onBlur={(event) => {
        const hour = Math.round(Number(event.target.value));
        if (Number.isFinite(hour) && hour >= min && hour <= max) {
          if (hour !== binding.value) binding.set(hour).catch(reportFailure(name));
        } else {
          event.target.value = String(binding.value);
        }
      }}
      className="tabular w-20 text-right"
    />
  );

  return (
    <Section title={t('sections.calendar')}>
      <SettingRow
        label={t('calendar.view.label')}
        description={t('calendar.view.description')}
        canReset={!view.isDefault}
        onReset={() => {
          view.reset().catch(reportFailure('calendar.view'));
        }}
      >
        {() => (
          <SegmentedControl
            aria-label={t('calendar.view.label')}
            value={view.value}
            onValueChange={(next) => {
              view.set(next).catch(reportFailure('calendar.view'));
            }}
            options={CALENDAR_VIEWS.map((value) => ({ value, label: t(`calendar.view.${value}`) }))}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('calendar.visible_start.label')}
        description={t('calendar.visible_start.description')}
        canReset={!startHour.isDefault}
        onReset={() => {
          startHour.reset().catch(reportFailure('calendar.visible_start_hour'));
        }}
      >
        {(labelId) => hourField(startHour, labelId, 0, 23, 'calendar.visible_start_hour')}
      </SettingRow>

      <SettingRow
        label={t('calendar.visible_end.label')}
        description={t('calendar.visible_end.description')}
        canReset={!endHour.isDefault}
        onReset={() => {
          endHour.reset().catch(reportFailure('calendar.visible_end_hour'));
        }}
      >
        {(labelId) => hourField(endHour, labelId, 1, 24, 'calendar.visible_end_hour')}
      </SettingRow>

      <SettingRow
        label={t('calendar.slot.label')}
        description={t('calendar.slot.description')}
        canReset={!slot.isDefault}
        onReset={() => {
          slot.reset().catch(reportFailure('calendar.slot_minutes'));
        }}
      >
        {(labelId) => (
          <NativeSelect
            aria-labelledby={labelId}
            value={slot.value}
            onChange={(event) => {
              const next = SLOT_MINUTES.find((minutes) => minutes === Number(event.target.value));
              if (next) slot.set(next).catch(reportFailure('calendar.slot_minutes'));
            }}
          >
            {SLOT_MINUTES.map((minutes) => (
              <option key={minutes} value={minutes}>
                {t('calendar.slot.option', { minutes })}
              </option>
            ))}
          </NativeSelect>
        )}
      </SettingRow>

      <SettingRow
        label={t('calendar.default_duration.label')}
        description={t('calendar.default_duration.description')}
        canReset={!duration.isDefault}
        onReset={() => {
          duration.reset().catch(reportFailure('calendar.default_duration_minutes'));
        }}
      >
        {(labelId) => (
          <span className="flex items-center gap-2">
            <TextInput
              type="number"
              inputMode="numeric"
              min={5}
              max={480}
              step={5}
              aria-labelledby={labelId}
              key={duration.value}
              defaultValue={duration.value}
              onBlur={(event) => {
                const minutes = Math.round(Number(event.target.value));
                if (Number.isFinite(minutes) && minutes >= 5 && minutes <= 480) {
                  if (minutes !== duration.value) {
                    duration.set(minutes).catch(reportFailure('calendar.default_duration_minutes'));
                  }
                } else {
                  event.target.value = String(duration.value);
                }
              }}
              className="tabular w-24 text-right"
            />
            <span className="text-[13px] text-text-muted">
              {t('calendar.default_duration.unit')}
            </span>
          </span>
        )}
      </SettingRow>

      <SettingRow
        label={t('calendar.column_width.label')}
        description={t('calendar.column_width.description')}
        canReset={!columnWidth.isDefault}
        onReset={() => {
          columnWidth.reset().catch(reportFailure('calendar.column_width'));
        }}
      >
        {(labelId) => (
          <span className="flex items-center gap-2">
            <TextInput
              type="number"
              inputMode="numeric"
              min={0}
              max={800}
              step={10}
              aria-labelledby={labelId}
              key={columnWidth.value}
              defaultValue={columnWidth.value}
              onBlur={(event) => {
                const px = Math.round(Number(event.target.value));
                const valid = Number.isFinite(px) && (px === 0 || (px >= 90 && px <= 800));
                if (valid) {
                  if (px !== columnWidth.value) {
                    columnWidth.set(px).catch(reportFailure('calendar.column_width'));
                  }
                } else {
                  event.target.value = String(columnWidth.value);
                }
              }}
              className="tabular w-24 text-right"
            />
            <span className="text-[13px] text-text-muted">{t('calendar.column_width.unit')}</span>
          </span>
        )}
      </SettingRow>

      {(
        [
          ['show_weekends', weekends],
          ['show_completed', completed],
          ['show_habits', habits],
          ['show_unscheduled', unscheduled],
        ] as const
      ).map(([name, binding]) => (
        <SettingRow
          key={name}
          label={t(`calendar.${name}.label`)}
          description={t(`calendar.${name}.description`)}
          canReset={!binding.isDefault}
          onReset={() => {
            binding.reset().catch(reportFailure(`calendar.${name}`));
          }}
        >
          {(labelId) => (
            <Switch
              aria-labelledby={labelId}
              checked={binding.value}
              onCheckedChange={(next) => {
                binding.set(next).catch(reportFailure(`calendar.${name}`));
              }}
            />
          )}
        </SettingRow>
      ))}
    </Section>
  );
}
