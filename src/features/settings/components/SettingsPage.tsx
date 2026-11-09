import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { LANGUAGES, type Language } from '@/i18n';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { resetSetting } from '../actions';
import { useSettingBinding } from '../hooks';
import { chooseTheme } from '../themeActions';
import { GamificationSettings } from './GamificationSettings';
import { CalendarSettings } from './CalendarSettings';
import { GoalsSettings } from './GoalsSettings';
import { HabitsSettings } from './HabitsSettings';
import { SkillsSettings } from './SkillsSettings';
import { Section } from './Section';
import { reportFailure } from './reportFailure';
import { SettingRow } from './SettingRow';
import { TasksSettings } from './TasksSettings';
import { ThemePicker } from './ThemePicker';

export function SettingsPage(): ReactElement {
  const { t } = useTranslation(['settings', 'common']);
  const theme = useSettingBinding('appearance.theme_id');
  const mode = useSettingBinding('appearance.mode');
  const language = useSettingBinding('general.language');
  const tray = useSettingBinding('general.minimize_to_tray');

  const resetAppearance = (): void => {
    Promise.all([resetSetting('appearance.theme_id'), resetSetting('appearance.mode')]).catch(
      reportFailure('appearance'),
    );
  };

  return (
    <div>
      <h1 className="mb-6 text-[24px] text-text">{t('settings:title')}</h1>

      <Section title={t('settings:sections.appearance')}>
        <SettingRow
          stacked
          label={t('settings:appearance.theme.label')}
          description={t('settings:appearance.theme.description')}
          canReset={!theme.isDefault || !mode.isDefault}
          onReset={resetAppearance}
        >
          {(labelId) => (
            <ThemePicker
              aria-labelledby={labelId}
              selectedId={theme.value}
              onSelect={(id) => {
                chooseTheme(id).catch(reportFailure('theme'));
              }}
            />
          )}
        </SettingRow>

        <SettingRow
          label={t('settings:appearance.mode.label')}
          description={t('settings:appearance.mode.description')}
          canReset={!mode.isDefault}
          onReset={() => {
            mode.reset().catch(reportFailure('mode'));
          }}
        >
          {() => (
            <SegmentedControl
              aria-label={t('settings:appearance.mode.label')}
              value={mode.value}
              onValueChange={(next) => {
                mode.set(next).catch(reportFailure('mode'));
              }}
              options={[
                { value: 'dark', label: t('settings:appearance.mode.dark') },
                { value: 'light', label: t('settings:appearance.mode.light') },
                { value: 'system', label: t('settings:appearance.mode.system') },
              ]}
            />
          )}
        </SettingRow>
      </Section>

      <Section title={t('settings:sections.general')}>
        <SettingRow
          label={t('settings:general.language.label')}
          description={t('settings:general.language.description')}
          canReset={!language.isDefault}
          onReset={() => {
            language.reset().catch(reportFailure('language'));
          }}
        >
          {() => (
            <SegmentedControl<Language>
              aria-label={t('settings:general.language.label')}
              value={language.value}
              onValueChange={(next) => {
                language.set(next).catch(reportFailure('language'));
              }}
              options={LANGUAGES.map((code) => ({
                value: code,
                label: t(`settings:languages.${code}`),
              }))}
            />
          )}
        </SettingRow>

        <SettingRow
          label={t('settings:general.minimize_to_tray.label')}
          description={t('settings:general.minimize_to_tray.description')}
          canReset={!tray.isDefault}
          onReset={() => {
            tray.reset().catch(reportFailure('minimize_to_tray'));
          }}
        >
          {(labelId) => (
            <Switch
              aria-labelledby={labelId}
              checked={tray.value}
              onCheckedChange={(next) => {
                tray.set(next).catch(reportFailure('minimize_to_tray'));
              }}
            />
          )}
        </SettingRow>
      </Section>

      <TasksSettings />
      <GoalsSettings />
      <HabitsSettings />
      <SkillsSettings />
      <CalendarSettings />
      <GamificationSettings />
    </div>
  );
}
