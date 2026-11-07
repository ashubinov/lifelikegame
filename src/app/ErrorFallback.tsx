import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { logger } from '@/services/logger';
import { Button } from '@/ui/Button';
import { formatErrorDetails } from './errorDetails';

interface ErrorFallbackProps {
  error: unknown;
  /** Re-renders the failed subtree. Omit for fatal (start-up) errors. */
  reset?: () => void;
  fatal?: boolean;
}

/** A calm fallback with "Copy error details" (docs/01-architecture.md §9). */
export function ErrorFallback({ error, reset, fatal = false }: ErrorFallbackProps): ReactElement {
  const { t } = useTranslation('shell');
  const [copied, setCopied] = useState(false);

  const copy = (): void => {
    navigator.clipboard
      .writeText(formatErrorDetails(error))
      .then(() => {
        setCopied(true);
      })
      .catch((failure: unknown) => {
        logger.warn('could not copy error details', failure);
      });
  };

  return (
    <div
      role="alert"
      className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center"
    >
      <h1 className="text-[20px] text-text">{fatal ? t('error.fatal_title') : t('error.title')}</h1>
      <p className="max-w-md text-[13px] text-text-muted">
        {fatal ? t('error.fatal_hint') : t('error.hint')}
      </p>
      <pre className="max-h-40 max-w-2xl overflow-auto rounded-md border border-border bg-bg-sunken p-3 text-left font-mono text-[12px] text-text-muted select-text">
        {error instanceof Error ? error.message : String(error)}
      </pre>
      <div className="flex gap-2">
        {reset ? (
          <Button variant="primary" onClick={reset}>
            {t('error.retry')}
          </Button>
        ) : (
          <Button
            variant="primary"
            onClick={() => {
              window.location.reload();
            }}
          >
            {t('error.reload')}
          </Button>
        )}
        <Button onClick={copy}>{copied ? t('error.copied') : t('error.copy_details')}</Button>
      </div>
    </div>
  );
}
