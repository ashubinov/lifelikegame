import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { parseDailyNotesConfig } from '@/domain/notes/daily';
import { notesActions } from '@/features/notes/actions';
import { getVaultRuntime, startVault, useVaultStatus } from '@/features/notes/runtime';
import { chooseFolder, isDesktopApp } from '@/services/platform';
import { Button } from '@/ui/Button';
import { TextInput, Textarea } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { useSettingBinding } from '../hooks';
import { Section } from './Section';
import { reportFailure } from './reportFailure';
import { SettingRow } from './SettingRow';

type TextKey =
  | 'vault.app_folder'
  | 'vault.goals_folder'
  | 'vault.skills_folder'
  | 'vault.notes_folder'
  | 'vault.templates_folder'
  | 'vault.daily_folder'
  | 'vault.daily_format'
  | 'vault.attachments_folder';
type SwitchKey =
  | 'vault.mirror_goals'
  | 'vault.mirror_skills'
  | 'editor.vim_mode'
  | 'editor.live_preview'
  | 'editor.spellcheck';

/** A text setting that saves when the field loses focus (an empty value is ignored). */
function TextSetting({ settingKey, ns }: { settingKey: TextKey; ns: string }): ReactElement {
  const { t } = useTranslation('settings');
  const binding = useSettingBinding(settingKey);
  return (
    <SettingRow
      label={t(`notes.${ns}.label` as never)}
      description={t(`notes.${ns}.description` as never)}
      canReset={!binding.isDefault}
      onReset={() => {
        binding.reset().catch(reportFailure(settingKey));
      }}
    >
      {(labelId) => (
        <TextInput
          aria-labelledby={labelId}
          key={binding.value}
          defaultValue={binding.value}
          onBlur={(event) => {
            const next = event.target.value.trim();
            if (next === '') event.target.value = binding.value;
            else if (next !== binding.value) {
              binding.set(next).catch(reportFailure(settingKey));
            }
          }}
          className="w-56"
        />
      )}
    </SettingRow>
  );
}

function SwitchSetting({ settingKey, ns }: { settingKey: SwitchKey; ns: string }): ReactElement {
  const { t } = useTranslation('settings');
  const binding = useSettingBinding(settingKey);
  return (
    <SettingRow
      label={t(`notes.${ns}.label` as never)}
      description={t(`notes.${ns}.description` as never)}
      canReset={!binding.isDefault}
      onReset={() => {
        binding.reset().catch(reportFailure(settingKey));
      }}
    >
      {(labelId) => (
        <Switch
          aria-labelledby={labelId}
          checked={binding.value}
          onCheckedChange={(next) => {
            binding.set(next).catch(reportFailure(settingKey));
          }}
        />
      )}
    </SettingRow>
  );
}

/** Settings → Notes & Obsidian (docs/features/settings.md, docs/obsidian.md). */
export function NotesSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const mode = useSettingBinding('vault.mode');
  const path = useSettingBinding('vault.path');
  const scope = useSettingBinding('vault.graph_scope');
  const ignore = useSettingBinding('vault.ignore');
  const template = useSettingBinding('vault.daily_template');
  const font = useSettingBinding('editor.font_family');
  const status = useVaultStatus();
  const [probe, setProbe] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const check = async (folder: string): Promise<void> => {
    try {
      const info = await getVaultRuntime().fs.probe(folder);
      setProbe(info.hasObsidian ? t('notes.path.found_obsidian') : t('notes.path.found_folder'));
    } catch {
      setProbe(t('notes.path.not_found'));
    }
  };

  const choose = async (): Promise<void> => {
    const picked = await chooseFolder();
    if (picked !== null) {
      await path.set(picked);
      await check(picked);
    }
  };

  /** Daily note folder / format / template from Obsidian's own Daily Notes settings. */
  const importDaily = async (): Promise<void> => {
    try {
      const { content } = await getVaultRuntime().fs.read('.obsidian/daily-notes.json');
      const config = parseDailyNotesConfig(content);
      const { setSettings } = await import('../actions');
      await setSettings({
        ...(config.folder ? { 'vault.daily_folder': config.folder } : {}),
        ...(config.format ? { 'vault.daily_format': config.format } : {}),
        ...(config.template ? { 'vault.daily_template': config.template } : {}),
      });
      setMessage(t('notes.daily_import.done'));
    } catch {
      setMessage(t('notes.daily_import.none'));
    }
  };

  return (
    <>
      <Section title={t('sections.notes')}>
        <SettingRow
          label={t('notes.mode.label')}
          description={t('notes.mode.description')}
          canReset={!mode.isDefault}
          onReset={() => {
            mode.reset().catch(reportFailure('vault.mode'));
          }}
        >
          {() => (
            <SegmentedControl<'builtin' | 'obsidian'>
              aria-label={t('notes.mode.label')}
              value={mode.value}
              onValueChange={(next) => {
                mode.set(next).catch(reportFailure('vault.mode'));
              }}
              options={[
                { value: 'builtin', label: t('notes.mode.builtin') },
                { value: 'obsidian', label: t('notes.mode.obsidian') },
              ]}
            />
          )}
        </SettingRow>

        {mode.value === 'obsidian' ? (
          <SettingRow
            label={t('notes.path.label')}
            description={probe ?? t('notes.path.description')}
            canReset={!path.isDefault}
            onReset={() => {
              path.reset().catch(reportFailure('vault.path'));
            }}
          >
            {(labelId) => (
              <span className="flex items-center gap-2">
                <TextInput
                  aria-labelledby={labelId}
                  key={path.value ?? ''}
                  defaultValue={path.value ?? ''}
                  placeholder="C:\Users\…\Obsidian\MyVault"
                  onBlur={(event) => {
                    const next = event.target.value.trim();
                    if (next !== (path.value ?? '')) {
                      path.set(next === '' ? null : next).catch(reportFailure('vault.path'));
                      if (next !== '') void check(next);
                    }
                  }}
                  className="w-64"
                />
                {isDesktopApp() ? (
                  <Button
                    onClick={() => {
                      choose().catch(reportFailure('vault.path'));
                    }}
                  >
                    {t('notes.path.choose')}
                  </Button>
                ) : null}
              </span>
            )}
          </SettingRow>
        ) : null}

        {mode.value === 'obsidian' ? (
          <TextSetting settingKey="vault.app_folder" ns="app_folder" />
        ) : null}

        <SettingRow
          label={t('notes.status.label')}
          description={status.info?.root ?? t('notes.status.none')}
        >
          {() => (
            <span className="flex flex-wrap items-center justify-end gap-2">
              <span className="text-[12px] text-text-muted" role="status">
                {t(`notes.status.${status.state}`, { count: status.notes })}
              </span>
              <Button onClick={() => void notesActions.rescan()}>{t('notes.status.rescan')}</Button>
              <Button onClick={() => void notesActions.revealVault()}>
                {t('notes.status.show_folder')}
              </Button>
              <Button
                onClick={() => {
                  void startVault({ reset: true });
                }}
              >
                {t('notes.status.reindex')}
              </Button>
            </span>
          )}
        </SettingRow>

        <SettingRow
          label={t('notes.graph_scope.label')}
          description={t('notes.graph_scope.description')}
          canReset={!scope.isDefault}
          onReset={() => {
            scope.reset().catch(reportFailure('vault.graph_scope'));
          }}
        >
          {() => (
            <SegmentedControl<'app_folder' | 'entire_vault'>
              aria-label={t('notes.graph_scope.label')}
              value={scope.value}
              onValueChange={(next) => {
                scope.set(next).catch(reportFailure('vault.graph_scope'));
              }}
              options={[
                { value: 'app_folder', label: t('notes.graph_scope.app_folder') },
                { value: 'entire_vault', label: t('notes.graph_scope.entire_vault') },
              ]}
            />
          )}
        </SettingRow>

        <SettingRow
          label={t('notes.ignore.label')}
          description={t('notes.ignore.description')}
          canReset={!ignore.isDefault}
          onReset={() => {
            ignore.reset().catch(reportFailure('vault.ignore'));
          }}
          stacked
        >
          {(labelId) => (
            <Textarea
              aria-labelledby={labelId}
              key={ignore.value.join('\n')}
              defaultValue={ignore.value.join('\n')}
              rows={3}
              placeholder="Archive/**"
              onBlur={(event) => {
                const next = event.target.value
                  .split('\n')
                  .map((line) => line.trim())
                  .filter((line) => line !== '');
                if (JSON.stringify(next) !== JSON.stringify(ignore.value)) {
                  ignore.set(next).catch(reportFailure('vault.ignore'));
                }
              }}
              className="w-full font-mono text-[12px]"
            />
          )}
        </SettingRow>
      </Section>

      <Section title={t('sections.notes_folders')}>
        <SwitchSetting settingKey="vault.mirror_goals" ns="mirror_goals" />
        <SwitchSetting settingKey="vault.mirror_skills" ns="mirror_skills" />
        <TextSetting settingKey="vault.goals_folder" ns="goals_folder" />
        <TextSetting settingKey="vault.skills_folder" ns="skills_folder" />
        <TextSetting settingKey="vault.notes_folder" ns="notes_folder" />
        <TextSetting settingKey="vault.templates_folder" ns="templates_folder" />
        <TextSetting settingKey="vault.attachments_folder" ns="attachments_folder" />
        <TextSetting settingKey="vault.daily_folder" ns="daily_folder" />
        <TextSetting settingKey="vault.daily_format" ns="daily_format" />
        <SettingRow
          label={t('notes.daily_template.label')}
          description={message ?? t('notes.daily_template.description')}
          canReset={!template.isDefault}
          onReset={() => {
            template.reset().catch(reportFailure('vault.daily_template'));
          }}
        >
          {(labelId) => (
            <span className="flex items-center gap-2">
              <TextInput
                aria-labelledby={labelId}
                key={template.value ?? ''}
                defaultValue={template.value ?? ''}
                placeholder="Templates/Daily.md"
                onBlur={(event) => {
                  const next = event.target.value.trim();
                  if (next !== (template.value ?? '')) {
                    template
                      .set(next === '' ? null : next)
                      .catch(reportFailure('vault.daily_template'));
                  }
                }}
                className="w-56"
              />
              <Button
                onClick={() => {
                  void importDaily();
                }}
              >
                {t('notes.daily_import.button')}
              </Button>
            </span>
          )}
        </SettingRow>
      </Section>

      <Section title={t('sections.editor')}>
        <SwitchSetting settingKey="editor.live_preview" ns="live_preview" />
        <SwitchSetting settingKey="editor.spellcheck" ns="spellcheck" />
        <SwitchSetting settingKey="editor.vim_mode" ns="vim_mode" />
        <SettingRow
          label={t('notes.font.label')}
          description={t('notes.font.description')}
          canReset={!font.isDefault}
          onReset={() => {
            font.reset().catch(reportFailure('editor.font_family'));
          }}
        >
          {() => (
            <SegmentedControl<'sans' | 'mono'>
              aria-label={t('notes.font.label')}
              value={font.value}
              onValueChange={(next) => {
                font.set(next).catch(reportFailure('editor.font_family'));
              }}
              options={[
                { value: 'sans', label: t('notes.font.sans') },
                { value: 'mono', label: t('notes.font.mono') },
              ]}
            />
          )}
        </SettingRow>
      </Section>
    </>
  );
}
