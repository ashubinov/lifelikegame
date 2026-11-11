import { Link } from '@tanstack/react-router';
import { Palette, Volume2 } from 'lucide-react';
import { useId, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { hasBackdrop } from '@/domain/theme/background';
import { playUiSound } from '@/services/uiSounds';
import { buttonVariants } from '@/ui/buttonVariants';
import { Button } from '@/ui/Button';
import { TextInput } from '@/ui/Input';
import { Slider } from '@/ui/Slider';
import { resetSetting } from '../actions';
import { useSettingBinding } from '../hooks';
import { chooseTheme } from '../themeActions';
import { BackgroundEditor } from './BackgroundEditor';
import { ChoiceSetting, SwitchSetting } from './controls';
import { reportFailure } from './reportFailure';
import { Section } from './Section';
import { SettingRow } from './SettingRow';
import { ThemePicker } from './ThemePicker';

/** Fonts that ship with Windows 11 (the field also accepts any installed family by name). */
const FONT_SUGGESTIONS = [
  'Inter',
  'Segoe UI',
  'Segoe UI Variable',
  'Calibri',
  'Aptos',
  'Arial',
  'Verdana',
  'Georgia',
  'Cambria',
  'Bahnschrift',
  'Cascadia Code',
  'Consolas',
];

function SliderSetting({
  setting,
  label,
  description,
  min,
  max,
  step,
  format,
  scale = 1,
}: {
  setting:
    | 'appearance.font_size'
    | 'appearance.line_height'
    | 'appearance.radius_scale'
    | 'appearance.glass_opacity'
    | 'appearance.glass_blur'
    | 'appearance.sound_volume';
  label: string;
  description?: string;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  /** The slider works in whole numbers: value × scale. */
  scale?: number;
}): ReactElement {
  const binding = useSettingBinding(setting);
  return (
    <SettingRow
      label={label}
      description={description}
      canReset={!binding.isDefault}
      onReset={() => {
        binding.reset().catch(reportFailure(setting));
      }}
    >
      {(labelId) => (
        <Slider
          aria-labelledby={labelId}
          value={Math.round(binding.value * scale)}
          min={min}
          max={max}
          step={step}
          format={format}
          onCommit={(value) => {
            binding.set(value / scale).catch(reportFailure(setting));
          }}
        />
      )}
    </SettingRow>
  );
}

/** Settings → Внешний вид (docs/03-design-system.md §9, docs/features/settings.md "Appearance"). */
export function AppearanceSettings(): ReactElement {
  const { t } = useTranslation(['settings', 'common']);
  const theme = useSettingBinding('appearance.theme_id');
  const mode = useSettingBinding('appearance.mode');
  const accent = useSettingBinding('appearance.accent_override');
  const font = useSettingBinding('appearance.font_family');
  const background = useSettingBinding('appearance.background');
  const sounds = useSettingBinding('appearance.sounds');
  const volume = useSettingBinding('appearance.sound_volume');
  const fontListId = useId();

  return (
    <Section title={t('settings:sections.appearance')}>
      <SettingRow
        stacked
        label={t('settings:appearance.theme.label')}
        description={t('settings:appearance.theme.description')}
        keywords="тема theme цвет"
        canReset={!theme.isDefault || !mode.isDefault}
        onReset={() => {
          Promise.all([resetSetting('appearance.theme_id'), resetSetting('appearance.mode')]).catch(
            reportFailure('appearance'),
          );
        }}
      >
        {(labelId) => (
          <div className="flex flex-col gap-3">
            <ThemePicker
              aria-labelledby={labelId}
              selectedId={theme.value}
              onSelect={(id) => {
                chooseTheme(id).catch(reportFailure('theme'));
              }}
            />
            <div>
              <Link to="/settings/themes" className={buttonVariants({ variant: 'secondary' })}>
                <Palette size={14} strokeWidth={1.75} aria-hidden="true" />
                {t('settings:appearance.theme_editor.open')}
              </Link>
            </div>
          </div>
        )}
      </SettingRow>

      <ChoiceSetting
        setting="appearance.mode"
        label={t('settings:appearance.mode.label')}
        description={t('settings:appearance.mode.description')}
        options={[
          { value: 'dark', label: t('settings:appearance.mode.dark') },
          { value: 'light', label: t('settings:appearance.mode.light') },
          { value: 'system', label: t('settings:appearance.mode.system') },
        ]}
      />

      <SettingRow
        label={t('settings:appearance.accent.label')}
        description={t('settings:appearance.accent.description')}
        keywords="accent акцент цвет"
        canReset={!accent.isDefault}
        onReset={() => {
          accent.reset().catch(reportFailure('accent'));
        }}
      >
        {(labelId) => (
          <span className="flex items-center gap-2">
            <input
              type="color"
              aria-labelledby={labelId}
              value={
                accent.value ??
                (getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() ||
                  '#7C8CFF')
              }
              onChange={(event) => {
                accent.set(event.target.value.toUpperCase()).catch(reportFailure('accent'));
              }}
              className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent"
            />
            <span className="tabular text-[12px] text-text-muted">
              {accent.value ?? t('settings:appearance.accent.from_theme')}
            </span>
          </span>
        )}
      </SettingRow>

      <SettingRow
        label={t('settings:appearance.font.label')}
        description={t('settings:appearance.font.description')}
        keywords="font шрифт"
        canReset={!font.isDefault}
        onReset={() => {
          font.reset().catch(reportFailure('font'));
        }}
      >
        {(labelId) => (
          <>
            <TextInput
              aria-labelledby={labelId}
              list={fontListId}
              key={font.value}
              defaultValue={font.value}
              maxLength={64}
              onBlur={(event) => {
                const next = event.target.value.trim();
                if (next && next !== font.value) font.set(next).catch(reportFailure('font'));
                else event.target.value = font.value;
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
              }}
              className="w-48"
            />
            <datalist id={fontListId}>
              {FONT_SUGGESTIONS.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </>
        )}
      </SettingRow>

      <SliderSetting
        setting="appearance.font_size"
        label={t('settings:appearance.font_size')}
        min={12}
        max={18}
        step={1}
        format={(v) => `${String(v)} px`}
      />
      <SliderSetting
        setting="appearance.line_height"
        label={t('settings:appearance.line_height')}
        min={120}
        max={200}
        step={5}
        scale={100}
        format={(v) => (v / 100).toFixed(2)}
      />
      <ChoiceSetting
        setting="appearance.density"
        label={t('settings:appearance.density.label')}
        description={t('settings:appearance.density.description')}
        options={[
          { value: 'compact', label: t('settings:appearance.density.compact') },
          { value: 'default', label: t('settings:appearance.density.default') },
          { value: 'comfortable', label: t('settings:appearance.density.comfortable') },
        ]}
      />
      <SliderSetting
        setting="appearance.radius_scale"
        label={t('settings:appearance.radius')}
        min={0}
        max={200}
        step={10}
        scale={100}
        format={(v) => `${String(v)} %`}
      />
      <ChoiceSetting
        setting="appearance.motion"
        label={t('settings:appearance.motion.label')}
        description={t('settings:appearance.motion.description')}
        options={[
          { value: 'system', label: t('settings:appearance.motion.system') },
          { value: 'full', label: t('settings:appearance.motion.full') },
          { value: 'reduced', label: t('settings:appearance.motion.reduced') },
          { value: 'none', label: t('settings:appearance.motion.none') },
        ]}
      />

      <BackgroundEditor />
      {hasBackdrop(background.value) ? (
        <>
          <SliderSetting
            setting="appearance.glass_opacity"
            label={t('settings:appearance.glass_opacity')}
            description={t('settings:appearance.glass_hint')}
            min={30}
            max={100}
            step={2}
            scale={100}
            format={(v) => `${String(v)} %`}
          />
          <SliderSetting
            setting="appearance.glass_blur"
            label={t('settings:appearance.glass_blur')}
            min={0}
            max={64}
            step={2}
            format={(v) => `${String(v)} px`}
          />
        </>
      ) : null}

      <SwitchSetting
        setting="appearance.sounds"
        label={t('settings:appearance.sounds.label')}
        description={t('settings:appearance.sounds.description')}
      />
      {sounds.value ? (
        <SettingRow
          label={t('settings:appearance.sounds.volume')}
          canReset={!volume.isDefault}
          onReset={() => {
            volume.reset().catch(reportFailure('sound_volume'));
          }}
        >
          {(labelId) => (
            <span className="flex items-center gap-2">
              <Slider
                aria-labelledby={labelId}
                value={Math.round(volume.value * 100)}
                min={0}
                max={100}
                step={5}
                format={(v) => `${String(v)} %`}
                onCommit={(v) => {
                  volume.set(v / 100).catch(reportFailure('sound_volume'));
                  playUiSound('check', v / 100);
                }}
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  playUiSound('level_up', volume.value);
                }}
              >
                <Volume2 size={14} strokeWidth={1.75} aria-hidden="true" />
                {t('settings:appearance.sounds.try')}
              </Button>
            </span>
          )}
        </SettingRow>
      ) : null}
    </Section>
  );
}
