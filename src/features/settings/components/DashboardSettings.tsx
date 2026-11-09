import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { CSV_DELIMITERS, type CsvDelimiter } from '@/domain/stats/csv';
import { Button } from '@/ui/Button';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { resetDashboardLayout } from '../../dashboard/layoutActions';
import { useSettingBinding } from '../hooks';
import { Section } from './Section';
import { reportFailure } from './reportFailure';
import { SettingRow } from './SettingRow';

/** Settings → Home and stats (docs/features/stats-and-dashboard.md). */
export function DashboardSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const compare = useSettingBinding('stats.compare');
  const delimiter = useSettingBinding('stats.csv_delimiter');
  const layout = useSettingBinding('dashboard.layout');

  return (
    <Section title={t('sections.dashboard')}>
      <SettingRow
        label={t('dashboard.compare.label')}
        description={t('dashboard.compare.description')}
        canReset={!compare.isDefault}
        onReset={() => {
          compare.reset().catch(reportFailure('stats.compare'));
        }}
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={compare.value}
            onCheckedChange={(next) => {
              compare.set(next).catch(reportFailure('stats.compare'));
            }}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('dashboard.csv_delimiter.label')}
        description={t('dashboard.csv_delimiter.description')}
        canReset={!delimiter.isDefault}
        onReset={() => {
          delimiter.reset().catch(reportFailure('stats.csv_delimiter'));
        }}
      >
        {() => (
          <SegmentedControl<CsvDelimiter>
            aria-label={t('dashboard.csv_delimiter.label')}
            value={delimiter.value}
            onValueChange={(next) => {
              delimiter.set(next).catch(reportFailure('stats.csv_delimiter'));
            }}
            options={CSV_DELIMITERS.map((value) => ({
              value,
              label: t(`dashboard.csv_delimiter.${value}`),
            }))}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('dashboard.layout.label')}
        description={t('dashboard.layout.description')}
        canReset={!layout.isDefault}
        onReset={resetDashboardLayout}
      >
        {() => (
          <Button size="sm" disabled={layout.isDefault} onClick={resetDashboardLayout}>
            {t('dashboard.layout.reset')}
          </Button>
        )}
      </SettingRow>
    </Section>
  );
}
