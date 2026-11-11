import { useRouterState } from '@tanstack/react-router';
import { useEffect, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { LANGUAGES, type Language } from '@/i18n';
import { Button } from '@/ui/Button';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { useOnboardingUi } from '../../profile/onboardingStore';
import { resetSetting } from '../actions';
import { useSettingBinding } from '../hooks';
import { chooseTheme } from '../themeActions';
import { AiSettings } from './AiSettings';
import { DashboardSettings } from './DashboardSettings';
import { GamificationSettings } from './GamificationSettings';
import { CalendarSettings } from './CalendarSettings';
import { GoalsSettings } from './GoalsSettings';
import { HabitsSettings } from './HabitsSettings';
import { NotesSettings } from './NotesSettings';
import { FocusSettings } from './FocusSettings';
import { HotkeysSettings } from './HotkeysSettings';
import { NotificationsSettings } from './NotificationsSettings';
import { ReviewsSettings } from './ReviewsSettings';
import { SwitchSetting } from './controls';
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
  const animatedAvatar = useSettingBinding('profile.animated_avatar');
  const autostart = useSettingBinding('general.autostart').value;
  const rerunOnboarding = useOnboardingUi((state) => state.open);
  const hash = useRouterState({ select: (state) => state.location.hash });

  // `/settings#ai` (from the AI panel and the onboarding step) scrolls to the AI block.
  useEffect(() => {
    if (hash !== 'ai') return;
    const frame = requestAnimationFrame(() => {
      document.getElementById('settings-ai')?.scrollIntoView({ block: 'start' });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [hash]);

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

        <SettingRow
          label={t('settings:general.animated_avatar.label')}
          description={t('settings:general.animated_avatar.description')}
          canReset={!animatedAvatar.isDefault}
          onReset={() => {
            animatedAvatar.reset().catch(reportFailure('animated_avatar'));
          }}
        >
          {(labelId) => (
            <Switch
              aria-labelledby={labelId}
              checked={animatedAvatar.value}
              onCheckedChange={(next) => {
                animatedAvatar.set(next).catch(reportFailure('animated_avatar'));
              }}
            />
          )}
        </SettingRow>

        <SettingRow
          label={t('settings:general.rerun_onboarding.label')}
          description={t('settings:general.rerun_onboarding.description')}
          canReset={false}
          onReset={() => undefined}
        >
          {() => (
            <Button onClick={rerunOnboarding}>
              {t('settings:general.rerun_onboarding.button')}
            </Button>
          )}
        </SettingRow>
      </Section>

      <TasksSettings />
      <GoalsSettings />
      <HabitsSettings />
      <SkillsSettings />
      <CalendarSettings />
      <DashboardSettings />
      <NotesSettings />
      <ReviewsSettings />
      <FocusSettings />
      <NotificationsSettings />
      <HotkeysSettings />
      <GamificationSettings />
      <AiSettings />
    </div>
  );
}
