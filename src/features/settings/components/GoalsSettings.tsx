import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { GOAL_SORTS } from '@/domain/goals/filter';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { useSettingBinding } from '../hooks';
import { Section } from './Section';
import { reportFailure } from './reportFailure';
import { SettingRow } from './SettingRow';

/** Settings → Goals (docs/features/goals.md; the page also remembers its own toggles). */
export function GoalsSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const view = useSettingBinding('goals.view');
  const groupBy = useSettingBinding('goals.group_by');
  const sort = useSettingBinding('goals.sort');
  const zoom = useSettingBinding('goals.timeline_zoom');
  const suggest = useSettingBinding('goals.suggest_completion');

  return (
    <Section title={t('sections.goals')}>
      <SettingRow
        label={t('goals.view.label')}
        description={t('goals.view.description')}
        canReset={!view.isDefault}
        onReset={() => {
          view.reset().catch(reportFailure('goals.view'));
        }}
      >
        {() => (
          <SegmentedControl
            aria-label={t('goals.view.label')}
            value={view.value}
            onValueChange={(next) => {
              view.set(next).catch(reportFailure('goals.view'));
            }}
            options={[
              { value: 'list', label: t('goals.view.list') },
              { value: 'board', label: t('goals.view.board') },
              { value: 'timeline', label: t('goals.view.timeline') },
            ]}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('goals.group_by.label')}
        description={t('goals.group_by.description')}
        canReset={!groupBy.isDefault}
        onReset={() => {
          groupBy.reset().catch(reportFailure('goals.group_by'));
        }}
      >
        {() => (
          <SegmentedControl
            aria-label={t('goals.group_by.label')}
            value={groupBy.value}
            onValueChange={(next) => {
              groupBy.set(next).catch(reportFailure('goals.group_by'));
            }}
            options={[
              { value: 'area', label: t('goals.group_by.area') },
              { value: 'status', label: t('goals.group_by.status') },
            ]}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('goals.sort.label')}
        description={t('goals.sort.description')}
        canReset={!sort.isDefault}
        onReset={() => {
          sort.reset().catch(reportFailure('goals.sort'));
        }}
      >
        {() => (
          <SegmentedControl
            aria-label={t('goals.sort.label')}
            value={sort.value}
            onValueChange={(next) => {
              sort.set(next).catch(reportFailure('goals.sort'));
            }}
            options={GOAL_SORTS.map((value) => ({ value, label: t(`goals.sort.${value}`) }))}
            className="flex-wrap"
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('goals.timeline_zoom.label')}
        description={t('goals.timeline_zoom.description')}
        canReset={!zoom.isDefault}
        onReset={() => {
          zoom.reset().catch(reportFailure('goals.timeline_zoom'));
        }}
      >
        {() => (
          <SegmentedControl
            aria-label={t('goals.timeline_zoom.label')}
            value={zoom.value}
            onValueChange={(next) => {
              zoom.set(next).catch(reportFailure('goals.timeline_zoom'));
            }}
            options={[
              { value: 'month', label: t('goals.timeline_zoom.month') },
              { value: 'quarter', label: t('goals.timeline_zoom.quarter') },
            ]}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('goals.suggest_completion.label')}
        description={t('goals.suggest_completion.description')}
        canReset={!suggest.isDefault}
        onReset={() => {
          suggest.reset().catch(reportFailure('goals.suggest_completion'));
        }}
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={suggest.value}
            onCheckedChange={(next) => {
              suggest.set(next).catch(reportFailure('goals.suggest_completion'));
            }}
          />
        )}
      </SettingRow>
    </Section>
  );
}
