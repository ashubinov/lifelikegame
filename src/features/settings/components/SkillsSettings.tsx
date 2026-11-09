import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { skillXpToNext } from '@/domain/skills/levels';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { TextInput } from '@/ui/Input';
import { useSettingBinding } from '../hooks';
import { Section } from './Section';
import { reportFailure } from './reportFailure';
import { SettingRow } from './SettingRow';

/** Settings → Skills (docs/features/skill-tree.md, docs/04-gamification.md §3). */
export function SkillsSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const strict = useSettingBinding('skills.strict_locks');
  const resourceXp = useSettingBinding('skills.resource_xp');
  const curve = useSettingBinding('xp.skill_curve');
  const view = useSettingBinding('skills.view');
  const direction = useSettingBinding('skills.direction');
  const minimap = useSettingBinding('skills.show_minimap');

  return (
    <Section title={t('sections.skills')}>
      <SettingRow
        label={t('skills.strict_locks.label')}
        description={t('skills.strict_locks.description')}
        canReset={!strict.isDefault}
        onReset={() => {
          strict.reset().catch(reportFailure('skills.strict_locks'));
        }}
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={strict.value}
            onCheckedChange={(next) => {
              strict.set(next).catch(reportFailure('skills.strict_locks'));
            }}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('skills.resource_xp.label')}
        description={t('skills.resource_xp.description')}
        canReset={!resourceXp.isDefault}
        onReset={() => {
          resourceXp.reset().catch(reportFailure('skills.resource_xp'));
        }}
      >
        {(labelId) => (
          <span className="flex items-center gap-2">
            <TextInput
              type="number"
              inputMode="numeric"
              min={0}
              aria-labelledby={labelId}
              key={resourceXp.value}
              defaultValue={resourceXp.value}
              onBlur={(event) => {
                const xp = Math.round(Number(event.target.value));
                if (Number.isFinite(xp) && xp >= 0 && xp <= 10000) {
                  if (xp !== resourceXp.value) {
                    resourceXp.set(xp).catch(reportFailure('skills.resource_xp'));
                  }
                } else {
                  event.target.value = String(resourceXp.value);
                }
              }}
              className="tabular w-20 text-right"
            />
            <span className="text-[13px] text-text-muted">XP</span>
          </span>
        )}
      </SettingRow>

      <SettingRow
        label={t('skills.curve.label')}
        description={t('skills.curve.description', {
          first: skillXpToNext(0, curve.value),
          fifth: skillXpToNext(4, curve.value),
        })}
        canReset={!curve.isDefault}
        onReset={() => {
          curve.reset().catch(reportFailure('xp.skill_curve'));
        }}
      >
        {() => (
          <span className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-[12px] text-text-muted">
              {t('skills.curve.base')}
              <TextInput
                type="number"
                inputMode="decimal"
                min={5}
                key={`base-${String(curve.value.base)}`}
                defaultValue={curve.value.base}
                aria-label={t('skills.curve.base')}
                onBlur={(event) => {
                  const base = Number(event.target.value);
                  if (Number.isFinite(base) && base > 0 && base <= 100000) {
                    if (base !== curve.value.base) {
                      curve.set({ ...curve.value, base }).catch(reportFailure('xp.skill_curve'));
                    }
                  } else {
                    event.target.value = String(curve.value.base);
                  }
                }}
                className="tabular w-20 text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[12px] text-text-muted">
              {t('skills.curve.growth')}
              <TextInput
                type="number"
                inputMode="decimal"
                step={0.05}
                min={1}
                max={3}
                key={`growth-${String(curve.value.growth)}`}
                defaultValue={curve.value.growth}
                aria-label={t('skills.curve.growth')}
                onBlur={(event) => {
                  const growth = Number(event.target.value);
                  if (Number.isFinite(growth) && growth >= 1 && growth <= 3) {
                    if (growth !== curve.value.growth) {
                      curve.set({ ...curve.value, growth }).catch(reportFailure('xp.skill_curve'));
                    }
                  } else {
                    event.target.value = String(curve.value.growth);
                  }
                }}
                className="tabular w-20 text-right"
              />
            </label>
          </span>
        )}
      </SettingRow>

      <SettingRow
        label={t('skills.view.label')}
        description={t('skills.view.description')}
        canReset={!view.isDefault}
        onReset={() => {
          view.reset().catch(reportFailure('skills.view'));
        }}
      >
        {() => (
          <SegmentedControl
            aria-label={t('skills.view.label')}
            value={view.value}
            onValueChange={(next) => {
              view.set(next).catch(reportFailure('skills.view'));
            }}
            options={[
              { value: 'canvas', label: t('skills.view.canvas') },
              { value: 'list', label: t('skills.view.list') },
            ]}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('skills.direction.label')}
        description={t('skills.direction.description')}
        canReset={!direction.isDefault}
        onReset={() => {
          direction.reset().catch(reportFailure('skills.direction'));
        }}
      >
        {() => (
          <SegmentedControl
            aria-label={t('skills.direction.label')}
            value={direction.value}
            onValueChange={(next) => {
              direction.set(next).catch(reportFailure('skills.direction'));
            }}
            options={[
              { value: 'TB', label: t('skills.direction.vertical') },
              { value: 'LR', label: t('skills.direction.horizontal') },
            ]}
          />
        )}
      </SettingRow>

      <SettingRow
        label={t('skills.minimap.label')}
        description={t('skills.minimap.description')}
        canReset={!minimap.isDefault}
        onReset={() => {
          minimap.reset().catch(reportFailure('skills.show_minimap'));
        }}
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={minimap.value}
            onCheckedChange={(next) => {
              minimap.set(next).catch(reportFailure('skills.show_minimap'));
            }}
          />
        )}
      </SettingRow>
    </Section>
  );
}
