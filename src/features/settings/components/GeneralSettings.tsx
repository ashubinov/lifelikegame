import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { LANGUAGES, type Language } from '@/i18n';
import { formatWithPattern } from '@/lib/dateFormat';
import { Button } from '@/ui/Button';
import { NativeSelect } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useOnboardingUi } from '../../profile/onboardingStore';
import { useSettingBinding, useSetting } from '../hooks';
import { ChoiceSetting, NumberSetting, SwitchSetting } from './controls';
import { reportFailure } from './reportFailure';
import { Section } from './Section';
import { SettingRow } from './SettingRow';

const DATE_FORMATS = ['dd.MM.yyyy', 'yyyy-MM-dd', 'dd/MM/yyyy', 'MM/dd/yyyy'] as const;
/** The example date shown for each pattern (the last day of a year reads unambiguously). */
const EXAMPLE_DATE = '2026-12-31';

/** Settings → Общие: language, calendar conventions, the window and the onboarding. */
export function GeneralSettings(): ReactElement {
  const { t } = useTranslation(['settings', 'common']);
  const language = useSettingBinding('general.language');
  const dateFormat = useSettingBinding('general.date_format');
  const autostart = useSetting('general.autostart');
  const rerunOnboarding = useOnboardingUi((state) => state.open);

  return (
    <Section title={t('settings:sections.general')}>
      <SettingRow
        label={t('settings:general.language.label')}
        description={t('settings:general.language.description')}
        keywords="language язык english русский"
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

      <ChoiceSetting
        setting="general.week_start"
        label={t('settings:general.week_start.label')}
        description={t('settings:general.week_start.description')}
        options={[
          { value: 'monday', label: t('settings:weekdays.monday') },
          { value: 'sunday', label: t('settings:weekdays.sunday') },
          { value: 'saturday', label: t('settings:weekdays.saturday') },
        ]}
      />
      <NumberSetting
        setting="general.day_start_hour"
        label={t('settings:general.day_start_hour.label')}
        description={t('settings:general.day_start_hour.description')}
        min={0}
        max={23}
        suffix={t('settings:general.day_start_hour.suffix')}
      />

      <SettingRow
        label={t('settings:general.date_format.label')}
        description={t('settings:general.date_format.description')}
        canReset={!dateFormat.isDefault}
        onReset={() => {
          dateFormat.reset().catch(reportFailure('date_format'));
        }}
      >
        {(labelId) => (
          <NativeSelect
            aria-labelledby={labelId}
            value={dateFormat.value}
            onChange={(event) => {
              dateFormat.set(event.target.value).catch(reportFailure('date_format'));
            }}
          >
            {(DATE_FORMATS as readonly string[]).includes(dateFormat.value) ? null : (
              <option value={dateFormat.value}>
                {formatWithPattern(EXAMPLE_DATE, dateFormat.value)}
              </option>
            )}
            {DATE_FORMATS.map((pattern) => (
              <option key={pattern} value={pattern}>
                {formatWithPattern(EXAMPLE_DATE, pattern)}
              </option>
            ))}
          </NativeSelect>
        )}
      </SettingRow>

      <ChoiceSetting
        setting="general.time_format"
        label={t('settings:general.time_format.label')}
        options={[
          { value: '24h', label: t('settings:general.time_format.24h') },
          { value: '12h', label: t('settings:general.time_format.12h') },
        ]}
      />

      <SwitchSetting
        setting="general.minimize_to_tray"
        label={t('settings:general.minimize_to_tray.label')}
        description={t('settings:general.minimize_to_tray.description')}
      />
      <SwitchSetting
        setting="general.autostart"
        label={t('settings:general.autostart.label')}
        description={t('settings:general.autostart.description')}
      />
      {autostart ? (
        <SwitchSetting
          setting="general.start_minimized"
          label={t('settings:general.start_minimized.label')}
          description={t('settings:general.start_minimized.description')}
        />
      ) : null}
      <SwitchSetting
        setting="profile.animated_avatar"
        label={t('settings:general.animated_avatar.label')}
        description={t('settings:general.animated_avatar.description')}
      />

      <SettingRow
        label={t('settings:general.rerun_onboarding.label')}
        description={t('settings:general.rerun_onboarding.description')}
      >
        {() => (
          <Button onClick={rerunOnboarding}>{t('settings:general.rerun_onboarding.button')}</Button>
        )}
      </SettingRow>
    </Section>
  );
}
