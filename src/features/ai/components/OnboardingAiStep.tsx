import { ExternalLink, Loader2 } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { findPreset, sortModels } from '@/services/ai/presets';
import { Button } from '@/ui/Button';
import { TextInput } from '@/ui/Input';
import { openExternalUrl } from '../../notes/actions';
import { aiActions } from '../actions';
import { useAiConfigured } from '../hooks';
import { getAiRuntime } from '../runtime';

/** The few services that work with nothing but a key; everything else is in Settings → AI. */
const ONBOARDING_PRESETS = ['gemini', 'groq', 'mistral', 'openrouter', 'cerebras'] as const;

type Status =
  | { kind: 'idle' }
  | { kind: 'testing' }
  | { kind: 'ok'; ms: number }
  | { kind: 'failed'; reason: string };

/**
 * The AI step of the first-run wizard (docs/features/profile-and-onboarding.md): a short table of
 * free services with links, one key input, "Test connection". Skipping is always possible.
 */
export function OnboardingAiStep(): ReactElement {
  const { t } = useTranslation('ai');
  const configured = useAiConfigured();
  const [presetId, setPresetId] = useState<(typeof ONBOARDING_PRESETS)[number]>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const preset = findPreset(presetId);

  const connect = async (): Promise<void> => {
    if (!preset || apiKey.trim() === '') return;
    setStatus({ kind: 'testing' });
    try {
      // A model the service really offers; the suggested one when the list cannot be read.
      let model = preset.suggestedModel ?? '';
      let contextTokens: number | null = null;
      try {
        const models = sortModels(
          await getAiRuntime().providers.probe({
            baseUrl: preset.baseUrl,
            apiKey,
            extraHeaders: preset.extraHeaders,
          }),
          preset,
        );
        const chosen = models.find((item) => item.id === preset.suggestedModel) ?? models[0];
        if (chosen) {
          model = chosen.id;
          contextTokens = chosen.contextTokens ?? null;
        }
      } catch (error) {
        // A wrong key shows here as well; the test below reports it with the same message.
        if (model === '') throw error;
      }
      const provider = await aiActions.providers.add({
        name: preset.name,
        baseUrl: preset.baseUrl,
        model,
        presetId: preset.id,
        apiKey,
        extraHeaders: preset.extraHeaders,
        contextTokens,
      });
      if (!provider) {
        setStatus({ kind: 'failed', reason: t('onboarding.failed', { reason: '' }) });
        return;
      }
      const result = await aiActions.providers.test(provider.id);
      setApiKey('');
      if (result?.ok) setStatus({ kind: 'ok', ms: result.latencyMs });
      else setStatus({ kind: 'failed', reason: result?.error?.message ?? '' });
    } catch (error) {
      setStatus({ kind: 'failed', reason: error instanceof Error ? error.message : String(error) });
    }
  };

  if (configured === true && status.kind !== 'ok' && status.kind !== 'testing') {
    return (
      <p className="rounded-lg border border-border bg-bg-elevated p-3 text-[13px] text-success">
        {t('onboarding.already')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <ul className="overflow-hidden rounded-lg border border-border">
        {ONBOARDING_PRESETS.map((id) => {
          const item = findPreset(id);
          if (!item) return null;
          return (
            <li
              key={id}
              className="flex items-center gap-3 border-b border-border px-3 py-2 last:border-b-0"
            >
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <input
                  type="radio"
                  name="onboarding-provider"
                  className="accent-[var(--accent)]"
                  checked={presetId === id}
                  onChange={() => {
                    setPresetId(id);
                  }}
                />
                <span className="min-w-0">
                  <span className="block truncate text-text">{item.name}</span>
                  <span className="block truncate text-[12px] text-text-muted">
                    {(t as unknown as (key: string) => string)(`presets.${id}`)}
                  </span>
                </span>
              </label>
              {item.signupUrl ? (
                <button
                  type="button"
                  className="flex shrink-0 items-center gap-1 text-[12px] text-accent hover:underline"
                  onClick={() => {
                    void openExternalUrl(item.signupUrl ?? '');
                  }}
                >
                  <ExternalLink size={11} aria-hidden="true" />
                  {t('wizard.get_key')}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <label className="flex flex-col gap-1 text-text-muted">
        {t('onboarding.key')}
        <TextInput
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={apiKey}
          onChange={(event) => {
            setApiKey(event.target.value);
          }}
        />
      </label>
      <p className="text-[12px] text-text-faint">{t('wizard.key_storage')}</p>
      <div className="flex items-center gap-3">
        <Button
          variant="secondary"
          disabled={apiKey.trim() === '' || status.kind === 'testing'}
          onClick={() => void connect()}
        >
          {status.kind === 'testing' ? (
            <Loader2 size={13} className="animate-spin" aria-hidden="true" />
          ) : null}
          {status.kind === 'testing' ? t('onboarding.testing') : t('onboarding.test')}
        </Button>
        {status.kind === 'ok' ? (
          <span className="text-success">{t('onboarding.ok', { ms: status.ms })}</span>
        ) : null}
        {status.kind === 'failed' ? (
          <span role="alert" className="text-danger">
            {t('onboarding.failed', { reason: status.reason })}
          </span>
        ) : null}
      </div>
      <p className="text-[12px] text-text-faint">{t('onboarding.more')}</p>
    </div>
  );
}
