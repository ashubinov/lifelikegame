import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { ModelInfo } from '@/domain/ai/chat';
import type { ProviderView } from '@/services/ai/providersService';
import { sortModels } from '@/services/ai/presets';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { NativeSelect, TextInput } from '@/ui/Input';
import { Switch } from '@/ui/Switch';
import { aiActions } from '../actions';

const numberOrNull = (text: string): number | null => {
  const value = Number(text);
  return text.trim() !== '' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;
};
const text = (value: number | null): string => (value === null ? '' : String(value));

/** Edit a saved provider: model, limits, capabilities, and the key (stored in the credential manager). */
export function ProviderEditDialog({
  provider,
  onClose,
}: {
  provider: ProviderView | null;
  onClose: () => void;
}): ReactElement | null {
  // Mounted per provider, so the form always starts from that provider's saved values.
  return provider ? (
    <ProviderEditForm key={provider.id} provider={provider} onClose={onClose} />
  ) : null;
}

function ProviderEditForm({
  provider,
  onClose,
}: {
  provider: ProviderView;
  onClose: () => void;
}): ReactElement {
  const { t } = useTranslation('ai');
  const [form, setForm] = useState({
    name: provider.name,
    baseUrl: provider.baseUrl,
    model: provider.model,
    rpm: text(provider.rpmLimit),
    rpd: text(provider.rpdLimit),
    tpm: text(provider.tpmLimit),
    context: text(provider.contextTokens),
    tools: provider.supportsTools,
    json: provider.supportsJson,
  });
  const [newKey, setNewKey] = useState('');
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [loading, setLoading] = useState(false);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]): void => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const loadModels = async (): Promise<void> => {
    setLoading(true);
    const list = await aiActions.providers.listModels(provider.id);
    setModels(list ? sortModels(list) : null);
    setLoading(false);
  };

  const save = async (): Promise<void> => {
    const updated = await aiActions.providers.update(provider.id, {
      name: form.name,
      baseUrl: form.baseUrl,
      model: form.model.trim(),
      rpmLimit: numberOrNull(form.rpm),
      rpdLimit: numberOrNull(form.rpd),
      tpmLimit: numberOrNull(form.tpm),
      contextTokens: numberOrNull(form.context),
      supportsTools: form.tools,
      supportsJson: form.json,
    });
    if (!updated) return;
    if (newKey.trim() !== '') await aiActions.providers.setKey(provider.id, newKey);
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('providers.edit_title')}
      showTitle
      className="max-h-[88vh] w-[520px] overflow-y-auto"
    >
      <form
        className="mt-3 flex flex-col gap-3 text-[13px]"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className="flex flex-col gap-1 text-text-muted">
          {t('wizard.name')}
          <TextInput
            value={form.name}
            onChange={(event) => {
              set('name', event.target.value);
            }}
          />
        </label>
        <label className="flex flex-col gap-1 text-text-muted">
          {t('wizard.base_url')}
          <TextInput
            value={form.baseUrl}
            onChange={(event) => {
              set('baseUrl', event.target.value);
            }}
          />
        </label>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-text-muted">
            <span>{t('wizard.model')}</span>
            <Button
              size="sm"
              variant="secondary"
              disabled={loading}
              onClick={() => void loadModels()}
            >
              {t('wizard.load_models')}
            </Button>
          </div>
          {models ? (
            <NativeSelect
              value={form.model}
              aria-label={t('wizard.model')}
              onChange={(event) => {
                set('model', event.target.value);
              }}
            >
              {models.some((item) => item.id === form.model) ? null : (
                <option value={form.model}>{form.model}</option>
              )}
              {models.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.id}
                </option>
              ))}
            </NativeSelect>
          ) : (
            <TextInput
              value={form.model}
              aria-label={t('wizard.model')}
              onChange={(event) => {
                set('model', event.target.value);
              }}
            />
          )}
        </div>
        <div className="grid grid-cols-4 gap-2">
          {(
            [
              ['rpm', 'wizard.limit_rpm'],
              ['rpd', 'wizard.limit_rpd'],
              ['tpm', 'wizard.limit_tpm'],
              ['context', 'providers.context_tokens'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex flex-col gap-1 text-text-muted">
              {t(label)}
              <TextInput
                type="number"
                min={1}
                value={form[key]}
                onChange={(event) => {
                  set(key, event.target.value);
                }}
              />
            </label>
          ))}
        </div>
        <div className="flex gap-6 text-text-muted">
          <label className="flex items-center gap-2">
            <Switch
              checked={form.tools}
              onCheckedChange={(next) => {
                set('tools', next);
              }}
              aria-label={t('providers.supports_tools')}
            />
            {t('providers.supports_tools')}
          </label>
          <label className="flex items-center gap-2">
            <Switch
              checked={form.json}
              onCheckedChange={(next) => {
                set('json', next);
              }}
              aria-label={t('providers.supports_json')}
            />
            {t('providers.supports_json')}
          </label>
        </div>
        <label className="flex flex-col gap-1 text-text-muted">
          {provider.hasKey ? t('providers.replace_key') : t('wizard.api_key')}
          <TextInput
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={newKey}
            placeholder={provider.hasKey ? '••••••••' : ''}
            onChange={(event) => {
              setNewKey(event.target.value);
            }}
          />
          <span className="text-[12px] text-text-faint">{t('wizard.key_storage')}</span>
        </label>
        <div className="mt-1 flex justify-between gap-2">
          {provider.hasKey ? (
            <Button
              variant="ghost"
              onClick={() => {
                void aiActions.providers.setKey(provider.id, null);
                onClose();
              }}
            >
              {t('providers.remove_key')}
            </Button>
          ) : (
            <span />
          )}
          <span className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t('ask.cancel')}
            </Button>
            <Button variant="primary" type="submit">
              {t('proposal.save')}
            </Button>
          </span>
        </div>
      </form>
    </Dialog>
  );
}
