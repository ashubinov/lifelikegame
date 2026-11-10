import {
  ArrowDown,
  ArrowUp,
  FlaskConical,
  MoreHorizontal,
  Pencil,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { describeTestError } from '@/domain/ai/chat';
import type { ProviderUsageSummary } from '@/domain/ai/types';
import type { ProviderView } from '@/services/ai/providersService';
import { Chip } from '@/ui/Chip';
import { IconButton } from '@/ui/IconButton';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from '@/ui/DropdownMenu';
import { Switch } from '@/ui/Switch';
import { toast } from '@/ui/toast/toastStore';
import { useFormatters } from '@/ui/useFormatters';
import { aiActions } from '../actions';

/** A recent failure that needs the person (a wrong key, a bad request), as opposed to a rate limit. */
const WARNING_STATUSES = new Set(['auth', 'bad_request', 'context_length']);

interface ProviderRowProps {
  provider: ProviderView;
  usage: ProviderUsageSummary | undefined;
  now: Date;
  first: boolean;
  last: boolean;
  onMove: (direction: -1 | 1) => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function ProviderRow({
  provider,
  usage,
  now,
  first,
  last,
  onMove,
  onEdit,
  onDelete,
}: ProviderRowProps): ReactElement {
  const { t } = useTranslation('ai');
  const fmt = useFormatters();
  const [testing, setTesting] = useState(false);

  const resting = provider.cooldownUntil !== null && new Date(provider.cooldownUntil) > now;
  const warning =
    usage?.lastError &&
    WARNING_STATUSES.has(usage.lastError.status) &&
    (usage.lastOk === null || usage.lastOk < usage.lastError.at)
      ? usage.lastError.status
      : null;

  const test = async (): Promise<void> => {
    setTesting(true);
    const result = await aiActions.providers.test(provider.id);
    setTesting(false);
    if (!result) return;
    if (result.ok) {
      toast.success(
        t('providers.test_ok', { ms: result.latencyMs }),
        result.supportsTools === false ? t('wizard.no_tools') : undefined,
      );
    } else {
      toast.error(
        t('providers.test_failed'),
        result.error ? describeTestError(result.error) : undefined,
      );
    }
  };

  return (
    <li className="flex items-center gap-3 border-b border-border py-3 last:border-b-0">
      <Switch
        checked={provider.enabled}
        aria-label={t('providers.enabled', { name: provider.name })}
        onCheckedChange={(enabled) => {
          void aiActions.providers.update(provider.id, { enabled });
        }}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[14px] text-text">{provider.name}</span>
          {provider.keyRef && !provider.hasKey ? (
            <Chip tone="danger">{t('providers.no_key')}</Chip>
          ) : null}
          {warning ? (
            <Chip tone="warning" icon={<TriangleAlert size={10} />}>
              {(t as unknown as (key: string) => string)(`providers.warning.${warning}`)}
            </Chip>
          ) : null}
          {resting && provider.cooldownUntil ? (
            <Chip tone="warning">
              {t('providers.resting_until', {
                time: fmt.clock(new Date(provider.cooldownUntil).toTimeString().slice(0, 5)),
              })}
            </Chip>
          ) : null}
          {!provider.supportsTools ? <Chip>{t('providers.no_tools')}</Chip> : null}
        </div>
        <p className="mt-0.5 truncate text-[12px] text-text-muted">
          {provider.model || t('providers.no_model')}
          {' · '}
          {provider.baseUrl}
        </p>
      </div>
      <IconButton
        label={t('providers.test')}
        disabled={testing}
        onClick={() => void test()}
        icon={<FlaskConical size={14} strokeWidth={1.75} />}
      />
      <IconButton
        label={t('providers.edit')}
        onClick={onEdit}
        icon={<Pencil size={14} strokeWidth={1.75} />}
      />
      <MenuRoot>
        <MenuTrigger asChild>
          <IconButton label={t('conversations.actions')} icon={<MoreHorizontal size={14} />} />
        </MenuTrigger>
        <MenuContent>
          <MenuItem
            icon={<ArrowUp size={13} />}
            disabled={first}
            onSelect={() => {
              onMove(-1);
            }}
          >
            {t('providers.move_up')}
          </MenuItem>
          <MenuItem
            icon={<ArrowDown size={13} />}
            disabled={last}
            onSelect={() => {
              onMove(1);
            }}
          >
            {t('providers.move_down')}
          </MenuItem>
          <MenuItem icon={<Trash2 size={13} />} tone="danger" onSelect={onDelete}>
            {t('providers.delete')}
          </MenuItem>
        </MenuContent>
      </MenuRoot>
    </li>
  );
}
