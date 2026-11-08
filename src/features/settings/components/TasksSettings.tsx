import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { DIFFICULTIES, type Difficulty } from '@/domain/tasks/types';
import { NativeSelect, TextInput } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { useSettingBinding } from '../hooks';
import { Section } from './Section';
import { reportFailure } from './reportFailure';
import { SettingRow } from './SettingRow';

const MIN_CAPACITY = 30;
const MAX_CAPACITY = 1440;

/** Settings → Tasks (docs/features/settings.md "Tasks"). */
export function TasksSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const defaultDate = useSettingBinding('tasks.quick_add_default_date');
  const rollover = useSettingBinding('tasks.rollover');
  const capacity = useSettingBinding('tasks.daily_capacity_minutes');
  const difficulty = useSettingBinding('tasks.default_difficulty');
  const showCompleted = useSettingBinding('tasks.show_completed_in_today');
  const confirmDelete = useSettingBinding('tasks.confirm_delete');

  return (
    <Section title={t('sections.tasks')}>
      <SettingRow
        label={t('tasks.quick_add_default_date.label')}
        description={t('tasks.quick_add_default_date.description')}
        canReset={!defaultDate.isDefault}
        onReset={() => {
          defaultDate.reset().catch(reportFailure('quick_add_default_date'));
        }}
      >
        {() => (
          <SegmentedControl
            aria-label={t('tasks.quick_add_default_date.label')}
            value={defaultDate.value}
            onValueChange={(next) => {
              defaultDate.set(next).catch(reportFailure('quick_add_default_date'));
            }}
            options={[
              { value: 'today', label: t('tasks.quick_add_default_date.today') },
              { value: 'none', label: t('tasks.quick_add_default_date.none') },
            ]}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('tasks.rollover.label')}
        description={t('tasks.rollover.description')}
        canReset={!rollover.isDefault}
        onReset={() => {
          rollover.reset().catch(reportFailure('rollover'));
        }}
      >
        {() => (
          <SegmentedControl
            aria-label={t('tasks.rollover.label')}
            value={rollover.value}
            onValueChange={(next) => {
              rollover.set(next).catch(reportFailure('rollover'));
            }}
            options={[
              { value: 'move_to_today', label: t('tasks.rollover.move_to_today') },
              { value: 'keep_overdue', label: t('tasks.rollover.keep_overdue') },
            ]}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('tasks.daily_capacity.label')}
        description={t('tasks.daily_capacity.description')}
        canReset={!capacity.isDefault}
        onReset={() => {
          capacity.reset().catch(reportFailure('daily_capacity'));
        }}
      >
        {(labelId) => (
          <span className="flex items-center gap-2">
            <TextInput
              type="number"
              inputMode="numeric"
              min={MIN_CAPACITY}
              max={MAX_CAPACITY}
              step={15}
              aria-labelledby={labelId}
              // Remounted when the stored value changes, so a reset shows the default.
              key={capacity.value}
              defaultValue={capacity.value}
              onBlur={(event) => {
                const minutes = Math.round(Number(event.target.value));
                if (
                  Number.isFinite(minutes) &&
                  minutes >= MIN_CAPACITY &&
                  minutes <= MAX_CAPACITY
                ) {
                  if (minutes !== capacity.value) {
                    capacity.set(minutes).catch(reportFailure('daily_capacity'));
                  }
                } else {
                  event.target.value = String(capacity.value);
                }
              }}
              className="tabular w-24 text-right"
            />
            <span className="text-[13px] text-text-muted">{t('tasks.daily_capacity.unit')}</span>
          </span>
        )}
      </SettingRow>

      <SettingRow
        label={t('tasks.default_difficulty.label')}
        description={t('tasks.default_difficulty.description')}
        canReset={!difficulty.isDefault}
        onReset={() => {
          difficulty.reset().catch(reportFailure('default_difficulty'));
        }}
      >
        {(labelId) => (
          <NativeSelect
            aria-labelledby={labelId}
            value={difficulty.value}
            onChange={(event) => {
              difficulty
                .set(event.target.value as Difficulty)
                .catch(reportFailure('default_difficulty'));
            }}
          >
            {DIFFICULTIES.map((value) => (
              <option key={value} value={value}>
                {t(`difficulty.${value}`)}
              </option>
            ))}
          </NativeSelect>
        )}
      </SettingRow>

      <SettingRow
        label={t('tasks.show_completed.label')}
        description={t('tasks.show_completed.description')}
        canReset={!showCompleted.isDefault}
        onReset={() => {
          showCompleted.reset().catch(reportFailure('show_completed'));
        }}
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={showCompleted.value}
            onCheckedChange={(next) => {
              showCompleted.set(next).catch(reportFailure('show_completed'));
            }}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('tasks.confirm_delete.label')}
        description={t('tasks.confirm_delete.description')}
        canReset={!confirmDelete.isDefault}
        onReset={() => {
          confirmDelete.reset().catch(reportFailure('confirm_delete'));
        }}
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={confirmDelete.value}
            onCheckedChange={(next) => {
              confirmDelete.set(next).catch(reportFailure('confirm_delete'));
            }}
          />
        )}
      </SettingRow>
    </Section>
  );
}
