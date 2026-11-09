import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { useSettingBinding } from '../hooks';
import { Section } from './Section';
import { reportFailure } from './reportFailure';
import { SettingRow } from './SettingRow';

/** Settings → XP and levels. The numeric rules (XP values, curve) join with the full page in M10. */
export function GamificationSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const allowDelevel = useSettingBinding('gamification.allow_delevel');
  const antiFarm = useSettingBinding('xp.anti_farm_enabled');
  const unlockAll = useSettingBinding('gamification.unlock_all_cosmetics');
  const celebration = useSettingBinding('appearance.celebration');
  const particles = useSettingBinding('appearance.xp_particles');

  return (
    <Section title={t('sections.gamification')}>
      <SettingRow
        label={t('gamification.allow_delevel.label')}
        description={t('gamification.allow_delevel.description')}
        canReset={!allowDelevel.isDefault}
        onReset={() => {
          allowDelevel.reset().catch(reportFailure('allow_delevel'));
        }}
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={allowDelevel.value}
            onCheckedChange={(next) => {
              allowDelevel.set(next).catch(reportFailure('allow_delevel'));
            }}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('gamification.anti_farm.label')}
        description={t('gamification.anti_farm.description')}
        canReset={!antiFarm.isDefault}
        onReset={() => {
          antiFarm.reset().catch(reportFailure('anti_farm'));
        }}
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={antiFarm.value}
            onCheckedChange={(next) => {
              antiFarm.set(next).catch(reportFailure('anti_farm'));
            }}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('gamification.unlock_all_cosmetics.label')}
        description={t('gamification.unlock_all_cosmetics.description')}
        canReset={!unlockAll.isDefault}
        onReset={() => {
          unlockAll.reset().catch(reportFailure('unlock_all_cosmetics'));
        }}
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={unlockAll.value}
            onCheckedChange={(next) => {
              unlockAll.set(next).catch(reportFailure('unlock_all_cosmetics'));
            }}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('gamification.celebration.label')}
        description={t('gamification.celebration.description')}
        canReset={!celebration.isDefault}
        onReset={() => {
          celebration.reset().catch(reportFailure('celebration'));
        }}
      >
        {() => (
          <SegmentedControl
            aria-label={t('gamification.celebration.label')}
            value={celebration.value}
            onValueChange={(next) => {
              celebration.set(next).catch(reportFailure('celebration'));
            }}
            options={[
              { value: 'off', label: t('gamification.celebration.off') },
              { value: 'subtle', label: t('gamification.celebration.subtle') },
              { value: 'full', label: t('gamification.celebration.full') },
            ]}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('gamification.xp_particles.label')}
        description={t('gamification.xp_particles.description')}
        canReset={!particles.isDefault}
        onReset={() => {
          particles.reset().catch(reportFailure('xp_particles'));
        }}
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={particles.value}
            onCheckedChange={(next) => {
              particles.set(next).catch(reportFailure('xp_particles'));
            }}
          />
        )}
      </SettingRow>
    </Section>
  );
}
