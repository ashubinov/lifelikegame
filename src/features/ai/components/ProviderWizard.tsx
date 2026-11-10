import { ArrowLeft, ExternalLink, Loader2 } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { describeTestError, type ModelInfo, type TestResult } from '@/domain/ai/chat';
import { checkBaseUrl } from '@/domain/ai/url';
import {
  PROVIDER_PRESETS,
  presetUrl,
  sortModels,
  type ProviderPreset,
} from '@/services/ai/presets';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { NativeSelect, TextInput } from '@/ui/Input';
import { openExternalUrl } from '../../notes/actions';
import { aiActions } from '../actions';
import { getAiRuntime } from '../runtime';

interface ProviderWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Start at this preset's form (the onboarding step names one). */
  initialPresetId?: string;
}

const numberOrNull = (text: string): number | null => {
  const value = Number(text);
  return text.trim() !== '' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;
};

/** "Add free provider": pick a service, paste its key, pick a model, test it. */
export function ProviderWizard({
  open,
  onOpenChange,
  initialPresetId,
}: ProviderWizardProps): ReactElement | null {
  // Mounted only while open, so every opening starts from a clean form.
  return open ? <WizardBody onOpenChange={onOpenChange} initialPresetId={initialPresetId} /> : null;
}

/** The starting form values for a preset (or for none: the list of services). */
function seedFor(preset: ProviderPreset | null) {
  return {
    preset,
    name: preset && !preset.custom ? preset.name : '',
    baseUrl: preset?.baseUrl ?? '',
    limits: {
      rpm: String(preset?.limits.rpm ?? ''),
      rpd: String(preset?.limits.rpd ?? ''),
      tpm: String(preset?.limits.tpm ?? ''),
    },
  };
}

function WizardBody({
  onOpenChange,
  initialPresetId,
}: Omit<ProviderWizardProps, 'open'>): ReactElement {
  const { t } = useTranslation('ai');
  const seed = seedFor(
    initialPresetId ? (PROVIDER_PRESETS.find((p) => p.id === initialPresetId) ?? null) : null,
  );
  const [preset, setPreset] = useState<ProviderPreset | null>(seed.preset);
  const [name, setName] = useState(seed.name);
  const [baseUrl, setBaseUrl] = useState(seed.baseUrl);
  const [accountId, setAccountId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [limits, setLimits] = useState(seed.limits);
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [model, setModel] = useState('');
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; test: TestResult } | null>(null);

  const choose = (next: ProviderPreset | null): void => {
    const fresh = seedFor(next);
    setPreset(fresh.preset);
    setName(fresh.name);
    setBaseUrl(fresh.baseUrl);
    setAccountId('');
    setApiKey('');
    setLimits(fresh.limits);
    setModels(null);
    setModel('');
    setModelsError(null);
    setResult(null);
  };

  const effectiveUrl = preset?.needsAccountId ? presetUrl(preset, accountId) : baseUrl;
  const urlCheck = checkBaseUrl(effectiveUrl);
  const keyMissing = preset?.needsKey === true && apiKey.trim() === '';
  const canProbe =
    urlCheck.ok && !keyMissing && !(preset?.needsAccountId && accountId.trim() === '');

  const loadModels = async (): Promise<void> => {
    if (!preset) return;
    setLoadingModels(true);
    setModelsError(null);
    try {
      const list = await getAiRuntime().providers.probe({
        baseUrl: effectiveUrl,
        apiKey,
        extraHeaders: preset.extraHeaders,
      });
      const sorted = sortModels(list, preset);
      setModels(sorted);
      setModel((current) => current || (sorted[0]?.id ?? ''));
    } catch (error) {
      setModels(null);
      setModelsError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoadingModels(false);
    }
  };

  const save = async (): Promise<void> => {
    if (!preset || !urlCheck.ok) return;
    setSaving(true);
    const context = models?.find((item) => item.id === model)?.contextTokens;
    const provider = await aiActions.providers.add({
      name: name.trim() || preset.name,
      baseUrl: effectiveUrl,
      model: model.trim(),
      presetId: preset.id,
      apiKey,
      extraHeaders: preset.extraHeaders,
      limits: {
        rpm: numberOrNull(limits.rpm),
        rpd: numberOrNull(limits.rpd),
        tpm: numberOrNull(limits.tpm),
      },
      contextTokens: context ?? null,
    });
    if (provider) {
      const test = await aiActions.providers.test(provider.id);
      if (test) setResult({ ok: test.ok, test });
      setApiKey('');
    }
    setSaving(false);
  };

  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      title={t('wizard.title')}
      description={preset ? undefined : t('wizard.pick_hint')}
      showTitle
      className="max-h-[88vh] w-[560px] overflow-y-auto"
    >
      {result ? (
        <div className="mt-4 flex flex-col gap-3 text-[13px]">
          <p className={result.ok ? 'text-success' : 'text-danger'}>
            {result.ok
              ? t('wizard.test_ok', { ms: result.test.latencyMs })
              : t('wizard.test_failed', {
                  reason: result.test.error ? describeTestError(result.test.error) : '',
                })}
          </p>
          {result.ok && result.test.supportsTools === false ? (
            <p className="text-warning">{t('wizard.no_tools')}</p>
          ) : null}
          {!result.ok ? <p className="text-text-muted">{t('wizard.test_failed_hint')}</p> : null}
          <div className="flex justify-end">
            <Button
              variant="primary"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('wizard.done')}
            </Button>
          </div>
        </div>
      ) : !preset ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {PROVIDER_PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                choose(item);
              }}
              className="rounded-lg border border-border bg-bg-elevated p-3 text-left transition-colors hover:border-accent hover:bg-accent-soft"
            >
              <span className="block text-[13px] text-text">
                {item.custom ? t('wizard.custom') : item.name}
              </span>
              <span className="mt-0.5 block text-[11.5px] leading-snug text-text-muted">
                {(t as unknown as (key: string) => string)(`presets.${item.id}`)}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <form
          className="mt-3 flex flex-col gap-3 text-[13px]"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <button
            type="button"
            onClick={() => {
              choose(null);
            }}
            className="flex w-fit items-center gap-1 text-[12px] text-text-muted hover:text-text"
          >
            <ArrowLeft size={12} aria-hidden="true" />
            {t('wizard.back')}
          </button>
          <p className="text-text-muted">
            {(t as unknown as (key: string) => string)(`presets.${preset.id}`)}
          </p>
          {preset.signupUrl ? (
            <button
              type="button"
              className="flex w-fit items-center gap-1 text-accent hover:underline"
              onClick={() => {
                void openExternalUrl(preset.signupUrl ?? '');
              }}
            >
              <ExternalLink size={12} aria-hidden="true" />
              {t('wizard.get_key')}
            </button>
          ) : null}
          <p className="text-[12px] text-text-faint">{t('wizard.limits_vary')}</p>
          {preset.id === 'ollama' ? (
            <p className="text-[12px] text-text-faint">{t('wizard.ollama_origins')}</p>
          ) : null}

          <label className="flex flex-col gap-1 text-text-muted">
            {t('wizard.name')}
            <TextInput
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </label>
          {preset.needsAccountId ? (
            <label className="flex flex-col gap-1 text-text-muted">
              {t('wizard.account_id')}
              <TextInput
                value={accountId}
                onChange={(event) => {
                  setAccountId(event.target.value);
                }}
              />
            </label>
          ) : (
            <label className="flex flex-col gap-1 text-text-muted">
              {t('wizard.base_url')}
              <TextInput
                value={baseUrl}
                placeholder="https://api.example.com/v1"
                aria-invalid={baseUrl !== '' && !urlCheck.ok}
                onChange={(event) => {
                  setBaseUrl(event.target.value);
                }}
              />
              {baseUrl !== '' && !urlCheck.ok ? (
                <span className="text-[12px] text-danger">
                  {t(
                    `providers.errors.${urlCheck.reason === 'insecure' ? 'insecure_url' : 'bad_url'}`,
                  )}
                </span>
              ) : null}
            </label>
          )}
          {preset.needsKey ? (
            <label className="flex flex-col gap-1 text-text-muted">
              {t('wizard.api_key')}
              <TextInput
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={apiKey}
                onChange={(event) => {
                  setApiKey(event.target.value);
                }}
              />
              <span className="text-[12px] text-text-faint">{t('wizard.key_storage')}</span>
            </label>
          ) : null}

          <div className="grid grid-cols-3 gap-2">
            {(['rpm', 'rpd', 'tpm'] as const).map((key) => (
              <label key={key} className="flex flex-col gap-1 text-text-muted">
                {t(`wizard.limit_${key}`)}
                <TextInput
                  type="number"
                  min={1}
                  value={limits[key]}
                  onChange={(event) => {
                    setLimits((current) => ({ ...current, [key]: event.target.value }));
                  }}
                />
              </label>
            ))}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-text-muted">
              <span>{t('wizard.model')}</span>
              <Button
                size="sm"
                variant="secondary"
                disabled={!canProbe || loadingModels}
                onClick={() => void loadModels()}
              >
                {loadingModels ? (
                  <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                ) : null}
                {t('wizard.load_models')}
              </Button>
            </div>
            {models ? (
              <NativeSelect
                value={model}
                onChange={(event) => {
                  setModel(event.target.value);
                }}
                aria-label={t('wizard.model')}
              >
                {models.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <TextInput
                value={model}
                aria-label={t('wizard.model')}
                placeholder={preset.suggestedModel ?? t('wizard.model_placeholder')}
                onChange={(event) => {
                  setModel(event.target.value);
                }}
              />
            )}
            {modelsError ? (
              <span className="text-[12px] text-warning">
                {t('wizard.models_failed', { reason: modelsError })}
              </span>
            ) : null}
          </div>

          <div className="mt-1 flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('ask.cancel')}
            </Button>
            <Button
              variant="primary"
              type="submit"
              disabled={saving || !urlCheck.ok || keyMissing || model.trim() === ''}
            >
              {saving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
              {t('wizard.add_and_test')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
