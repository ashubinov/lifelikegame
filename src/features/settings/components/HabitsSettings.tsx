import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { TextInput } from '@/ui/Input';
import { Switch } from '@/ui/Switch';
import { useSettingBinding } from '../hooks';
import { Section } from './Section';
import { reportFailure } from './reportFailure';
import { SettingRow } from './SettingRow';

const MAX_BACKFILL = 60;

/** Settings → Habits (docs/features/habits.md, docs/04-gamification.md §1.3 and §4.3). */
export function HabitsSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const backfill = useSettingBinding('habits.backfill_days');
  const partial = useSettingBinding('habits.partial_keeps_streak');
  const autoFreeze = useSettingBinding('streak.auto_freeze');

  return (
    <Section title={t('sections.habits')}>
      <SettingRow
        label={t('habits.backfill_days.label')}
        description={t('habits.backfill_days.description')}
        canReset={!backfill.isDefault}
        onReset={() => {
          backfill.reset().catch(reportFailure('habits.backfill_days'));
        }}
      >
        {(labelId) => (
          <span className="flex items-center gap-2">
            <TextInput
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_BACKFILL}
              aria-labelledby={labelId}
              key={backfill.value}
              defaultValue={backfill.value}
              onBlur={(event) => {
                const days = Math.round(Number(event.target.value));
                if (Number.isFinite(days) && days >= 0 && days <= MAX_BACKFILL) {
                  if (days !== backfill.value) {
                    backfill.set(days).catch(reportFailure('habits.backfill_days'));
                  }
                } else {
                  event.target.value = String(backfill.value);
                }
              }}
              className="tabular w-20 text-right"
            />
            <span className="text-[13px] text-text-muted">{t('habits.backfill_days.unit')}</span>
          </span>
        )}
      </SettingRow>

      <SettingRow
        label={t('habits.partial_keeps_streak.label')}
        description={t('habits.partial_keeps_streak.description')}
        canReset={!partial.isDefault}
        onReset={() => {
          partial.reset().catch(reportFailure('habits.partial_keeps_streak'));
        }}
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={partial.value}
            onCheckedChange={(next) => {
              partial.set(next).catch(reportFailure('habits.partial_keeps_streak'));
            }}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('habits.auto_freeze.label')}
        description={t('habits.auto_freeze.description')}
        canReset={!autoFreeze.isDefault}
        onReset={() => {
          autoFreeze.reset().catch(reportFailure('streak.auto_freeze'));
        }}
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={autoFreeze.value}
            onCheckedChange={(next) => {
              autoFreeze.set(next).catch(reportFailure('streak.auto_freeze'));
            }}
          />
        )}
      </SettingRow>
    </Section>
  );
}
