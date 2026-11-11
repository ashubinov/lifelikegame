import { useState, type ReactElement, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { isValidPin, PIN_MAX_LENGTH, PIN_MIN_LENGTH } from '@/domain/lock/pin';
import { checkPin, disableLock, lockNow, setPin } from '@/features/lock/service';
import { dataFiles } from '@/services/dataFiles';
import { logger } from '@/services/logger';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextInput } from '@/ui/Input';
import { Switch } from '@/ui/Switch';
import { toast } from '@/ui/toast/toastStore';
import { useSetting } from '../hooks';
import { NumberSetting } from './controls';
import { Section } from './Section';
import { SettingRow } from './SettingRow';

type PinDialog = 'enable' | 'change' | 'disable' | null;

function PinField({
  label,
  value,
  onChange,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}): ReactElement {
  return (
    <label className="flex flex-col gap-1 text-[13px] text-text-muted">
      {label}
      <TextInput
        type="password"
        inputMode="numeric"
        autoComplete="off"
        autoFocus={autoFocus}
        maxLength={PIN_MAX_LENGTH}
        value={value}
        onChange={(event) => {
          onChange(event.target.value.replace(/\D/g, ''));
        }}
        className="tabular tracking-[0.3em]"
      />
    </label>
  );
}

/** Set / change / remove the PIN. "change" and "disable" ask for the current PIN first. */
function PinDialogContent({
  kind,
  onDone,
}: {
  kind: Exclude<PinDialog, null>;
  onDone: () => void;
}): ReactElement {
  const { t } = useTranslation('settings');
  const [current, setCurrent] = useState('');
  const [pin, setPinText] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needsCurrent = kind !== 'enable';
  const needsNew = kind !== 'disable';

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (needsNew && !isValidPin(pin)) {
      setError(t('privacy.pin.invalid', { min: PIN_MIN_LENGTH, max: PIN_MAX_LENGTH }));
      return;
    }
    if (needsNew && pin !== repeat) {
      setError(t('privacy.pin.mismatch'));
      return;
    }
    setBusy(true);
    const run = async (): Promise<void> => {
      if (kind === 'disable') {
        if (!(await disableLock(current))) {
          setError(t('privacy.pin.wrong'));
          return;
        }
        toast.success(t('privacy.pin.disabled'));
        onDone();
        return;
      }
      if (kind === 'change' && !(await checkPin(current))) {
        setError(t('privacy.pin.wrong'));
        return;
      }
      await setPin(pin);
      toast.success(kind === 'enable' ? t('privacy.pin.enabled') : t('privacy.pin.changed'));
      onDone();
    };
    run()
      .catch((err: unknown) => {
        logger.error('saving the app-lock PIN failed', err);
        setError(t('privacy.pin.failed'));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {needsCurrent ? (
        <PinField
          label={t('privacy.pin.current')}
          value={current}
          onChange={setCurrent}
          autoFocus
        />
      ) : null}
      {needsNew ? (
        <>
          <PinField
            label={t('privacy.pin.new')}
            value={pin}
            onChange={setPinText}
            autoFocus={!needsCurrent}
          />
          <PinField label={t('privacy.pin.repeat')} value={repeat} onChange={setRepeat} />
        </>
      ) : null}
      <p role="alert" className="min-h-5 text-[13px] text-danger">
        {error}
      </p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          {t('privacy.pin.cancel')}
        </Button>
        <Button type="submit" variant={kind === 'disable' ? 'danger' : 'primary'} disabled={busy}>
          {t(`privacy.pin.submit_${kind}`)}
        </Button>
      </div>
    </form>
  );
}

/** Settings → Приватность и безопасность (docs/features/settings.md "Privacy & security"). */
export function PrivacySettings(): ReactElement {
  const { t } = useTranslation('settings');
  const enabled = useSetting('privacy.app_lock');
  const [dialog, setDialog] = useState<PinDialog>(null);
  const desktop = dataFiles.available();

  const clearLogs = (): void => {
    dataFiles
      .clearLogs()
      .then((count) => {
        toast.success(t('privacy.logs.cleared', { count }));
      })
      .catch((error: unknown) => {
        logger.error('clearing logs failed', error);
        toast.error(t('privacy.logs.failed'));
      });
  };

  return (
    <Section title={t('sections.privacy')}>
      <SettingRow
        label={t('privacy.app_lock.label')}
        description={t('privacy.app_lock.description')}
        keywords="pin пин пароль блокировка lock"
      >
        {(labelId) => (
          <Switch
            aria-labelledby={labelId}
            checked={enabled}
            onCheckedChange={(next) => {
              setDialog(next ? 'enable' : 'disable');
            }}
          />
        )}
      </SettingRow>
      {enabled ? (
        <>
          <NumberSetting
            setting="privacy.lock_after_minutes"
            label={t('privacy.lock_after.label')}
            description={t('privacy.lock_after.description')}
            min={1}
            max={240}
            suffix={t('privacy.lock_after.suffix')}
          />
          <SettingRow label={t('privacy.pin.change_label')}>
            {() => (
              <span className="flex gap-2">
                <Button
                  onClick={() => {
                    setDialog('change');
                  }}
                >
                  {t('privacy.pin.change')}
                </Button>
                <Button variant="ghost" onClick={lockNow}>
                  {t('privacy.lock_now')}
                </Button>
              </span>
            )}
          </SettingRow>
        </>
      ) : null}
      <SettingRow
        label={t('privacy.logs.label')}
        description={t('privacy.logs.description')}
        keywords="logs журнал логи"
      >
        {() => (
          <span className="flex gap-2">
            <Button
              disabled={!desktop}
              onClick={() => {
                dataFiles.openLogsFolder().catch((error: unknown) => {
                  logger.error('opening the logs folder failed', error);
                });
              }}
            >
              {t('privacy.logs.open')}
            </Button>
            <Button variant="ghost" disabled={!desktop} onClick={clearLogs}>
              {t('privacy.logs.clear')}
            </Button>
          </span>
        )}
      </SettingRow>

      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={dialog ? t(`privacy.pin.title_${dialog}`) : ''}
        description={dialog === 'enable' ? t('privacy.pin.enable_hint') : undefined}
        showTitle
      >
        {dialog ? (
          <PinDialogContent
            kind={dialog}
            onDone={() => {
              setDialog(null);
            }}
          />
        ) : null}
      </Dialog>
    </Section>
  );
}
