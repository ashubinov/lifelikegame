import { Plus } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { aiActions } from '@/features/ai/actions';
import { MemoryEditor } from '@/features/ai/components/MemoryEditor';
import { ProviderEditDialog } from '@/features/ai/components/ProviderEditDialog';
import { ProviderRow } from '@/features/ai/components/ProviderRow';
import { ProviderWizard } from '@/features/ai/components/ProviderWizard';
import { UsagePanel } from '@/features/ai/components/UsagePanel';
import { useProviders, useUsage } from '@/features/ai/hooks';
import type { ProviderView } from '@/services/ai/providersService';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { NativeSelect, TextInput } from '@/ui/Input';
import { Switch } from '@/ui/Switch';
import { useSettingBinding } from '../hooks';
import { Section } from './Section';
import { reportFailure } from './reportFailure';
import { SettingRow } from './SettingRow';

const LANGUAGES = ['ru', 'en', 'uk', 'de', 'fr', 'es'] as const;

function SwitchRow({
  settingKey,
  label,
  description,
}: {
  settingKey:
    | 'ai.fallback_enabled'
    | 'ai.stream'
    | 'ai.share_notes_content'
    | 'ai.share_reviews'
    | 'ai.share_bio'
    | 'ai.show_context_preview';
  label: string;
  description: string;
}): ReactElement {
  const binding = useSettingBinding(settingKey);
  return (
    <SettingRow
      label={label}
      description={description}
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

/** Settings → AI (docs/ai/): providers, behaviour, privacy, memory and usage. */
export function AiSettings(): ReactElement {
  const { t } = useTranslation('ai');
  const providers = useProviders();
  const usage = useUsage();
  const temperature = useSettingBinding('ai.temperature');
  const maxTokens = useSettingBinding('ai.max_output_tokens');
  const language = useSettingBinding('ai.response_language');
  const [wizard, setWizard] = useState(false);
  const [editing, setEditing] = useState<ProviderView | null>(null);
  const [deleting, setDeleting] = useState<ProviderView | null>(null);
  const now = new Date();

  const move = (index: number, direction: -1 | 1): void => {
    if (!providers) return;
    const ids = providers.map((provider) => provider.id);
    const target = index + direction;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target] ?? '', ids[index] ?? ''];
    void aiActions.providers.reorder(ids);
  };

  return (
    <div id="settings-ai">
      <Section title={t('settings.providers_title')}>
        <div className="py-4">
          <p className="mb-3 max-w-xl text-[13px] text-text-muted">
            {t('settings.providers_hint')}
          </p>
          {providers && providers.length > 0 ? (
            <ul>
              {providers.map((provider, index) => (
                <ProviderRow
                  key={provider.id}
                  provider={provider}
                  usage={usage?.get(provider.id)}
                  now={now}
                  first={index === 0}
                  last={index === providers.length - 1}
                  onMove={(direction) => {
                    move(index, direction);
                  }}
                  onEdit={() => {
                    setEditing(provider);
                  }}
                  onDelete={() => {
                    setDeleting(provider);
                  }}
                />
              ))}
            </ul>
          ) : (
            <p className="rounded-md border border-dashed border-border-strong px-3 py-4 text-[13px] text-text-muted">
              {t('settings.no_providers')}
            </p>
          )}
          <Button
            className="mt-3"
            variant="primary"
            size="sm"
            onClick={() => {
              setWizard(true);
            }}
          >
            <Plus size={14} aria-hidden="true" />
            {t('settings.add_provider')}
          </Button>
        </div>
      </Section>

      <Section title={t('settings.behaviour_title')}>
        <SwitchRow
          settingKey="ai.fallback_enabled"
          label={t('settings.fallback.label')}
          description={t('settings.fallback.description')}
        />
        <SwitchRow
          settingKey="ai.stream"
          label={t('settings.stream.label')}
          description={t('settings.stream.description')}
        />
        <SettingRow
          label={t('settings.temperature.label')}
          description={t('settings.temperature.description')}
          canReset={!temperature.isDefault}
          onReset={() => {
            temperature.reset().catch(reportFailure('ai.temperature'));
          }}
        >
          {(labelId) => (
            <TextInput
              type="number"
              step={0.1}
              min={0}
              max={2}
              aria-labelledby={labelId}
              key={temperature.value}
              defaultValue={temperature.value}
              className="tabular w-20 text-right"
              onBlur={(event) => {
                const value = Number(event.target.value);
                if (Number.isFinite(value) && value >= 0 && value <= 2) {
                  if (value !== temperature.value)
                    temperature.set(value).catch(reportFailure('ai.temperature'));
                } else event.target.value = String(temperature.value);
              }}
            />
          )}
        </SettingRow>
        <SettingRow
          label={t('settings.max_tokens.label')}
          description={t('settings.max_tokens.description')}
          canReset={!maxTokens.isDefault}
          onReset={() => {
            maxTokens.reset().catch(reportFailure('ai.max_output_tokens'));
          }}
        >
          {(labelId) => (
            <TextInput
              type="number"
              min={128}
              max={32768}
              aria-labelledby={labelId}
              key={maxTokens.value}
              defaultValue={maxTokens.value}
              className="tabular w-24 text-right"
              onBlur={(event) => {
                const value = Math.round(Number(event.target.value));
                if (Number.isFinite(value) && value >= 128 && value <= 32768) {
                  if (value !== maxTokens.value)
                    maxTokens.set(value).catch(reportFailure('ai.max_output_tokens'));
                } else event.target.value = String(maxTokens.value);
              }}
            />
          )}
        </SettingRow>
        <SettingRow
          label={t('settings.language.label')}
          description={t('settings.language.description')}
          canReset={!language.isDefault}
          onReset={() => {
            language.reset().catch(reportFailure('ai.response_language'));
          }}
        >
          {(labelId) => (
            <NativeSelect
              aria-labelledby={labelId}
              value={language.value}
              onChange={(event) => {
                language.set(event.target.value).catch(reportFailure('ai.response_language'));
              }}
            >
              {LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {t(`settings.language.names.${code}`)}
                </option>
              ))}
            </NativeSelect>
          )}
        </SettingRow>
      </Section>

      <Section title={t('settings.privacy_title')}>
        <SwitchRow
          settingKey="ai.share_notes_content"
          label={t('settings.share_notes.label')}
          description={t('settings.share_notes.description')}
        />
        <SwitchRow
          settingKey="ai.share_reviews"
          label={t('settings.share_reviews.label')}
          description={t('settings.share_reviews.description')}
        />
        <SwitchRow
          settingKey="ai.share_bio"
          label={t('settings.share_bio.label')}
          description={t('settings.share_bio.description')}
        />
        <SwitchRow
          settingKey="ai.show_context_preview"
          label={t('settings.preview.label')}
          description={t('settings.preview.description')}
        />
      </Section>

      <Section title={t('settings.memory_title')}>
        <MemoryEditor />
      </Section>

      <Section title={t('settings.usage_title')}>
        <UsagePanel />
      </Section>

      <ProviderWizard open={wizard} onOpenChange={setWizard} />
      <ProviderEditDialog
        provider={editing}
        onClose={() => {
          setEditing(null);
        }}
      />
      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t('providers.delete_title', { name: deleting?.name ?? '' })}
        description={t('providers.delete_hint')}
        showTitle
      >
        <div className="mt-4 flex justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setDeleting(null);
            }}
          >
            {t('ask.cancel')}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (deleting) void aiActions.providers.remove(deleting.id);
              setDeleting(null);
            }}
          >
            {t('providers.delete')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
