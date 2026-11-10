import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { ReactElement } from 'react';
import { Button } from '@/ui/Button';
import { useFormatters } from '@/ui/useFormatters';
import { describeFailure } from '../actions';

/** "Все провайдеры недоступны": the reason per provider and when the first one comes back. */
export function FailureNotice({
  error,
  onRetry,
}: {
  error: Error;
  onRetry: () => void;
}): ReactElement {
  const { t } = useTranslation('ai');
  const fmt = useFormatters();
  const navigate = useNavigate();
  const failure = describeFailure(error);
  const reasonText = t as unknown as (key: string, options?: Record<string, unknown>) => string;
  const time = (iso: string): string => fmt.clock(new Date(iso).toTimeString().slice(0, 5));

  return (
    <div role="alert" className="rounded-lg border border-border bg-bg-elevated p-3 text-[12.5px]">
      <p className="text-text">
        {failure.kind === 'no_providers'
          ? t('errors.no_providers_title')
          : failure.kind === 'all_failed'
            ? t('errors.all_failed_title')
            : failure.kind === 'empty_answer'
              ? t('errors.empty_title')
              : t('errors.other_title')}
      </p>
      {failure.error && failure.kind === 'all_failed' ? (
        <>
          <ul className="mt-2 flex flex-col gap-1 text-text-muted">
            {failure.error.failures.map((item) => (
              <li key={`${item.providerId}-${item.code}`}>
                <span className="text-text">{item.providerName}</span>:{' '}
                {reasonText(`errors.reason.${item.code}`)}
                {item.retryAt ? ` · ${t('errors.until', { time: time(item.retryAt) })}` : ''}
              </li>
            ))}
          </ul>
          {failure.error.earliestRetryAt ? (
            <p className="mt-2 text-text-muted">
              {t('errors.earliest', { time: time(failure.error.earliestRetryAt) })}
            </p>
          ) : null}
        </>
      ) : null}
      {failure.empty ? (
        <p className="mt-1 text-text-muted">
          {t(failure.empty.reason === 'length' ? 'errors.empty_length' : 'errors.empty_plain', {
            model: failure.empty.model,
          })}
        </p>
      ) : null}
      {failure.kind === 'other' ? (
        <p className="mt-1 text-text-muted">{t('errors.other_hint')}</p>
      ) : null}
      <div className="mt-3 flex gap-2">
        {failure.kind !== 'no_providers' ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            {t('errors.retry')}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            void navigate({ to: '/settings', hash: 'ai' });
          }}
        >
          {t('errors.open_settings')}
        </Button>
      </div>
    </div>
  );
}
