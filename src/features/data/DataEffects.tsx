import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { dataFiles } from '@/services/dataFiles';
import { logger } from '@/services/logger';
import { toast } from '@/ui/toast/toastStore';
import { autoPurgeTrash, runAutoBackupIfDue } from './service';

/** First automatic-backup check after start (the app is busy enough in its first minute). */
const FIRST_CHECK_MS = 60_000;
const CHECK_EVERY_MS = 60 * 60_000;

/**
 * Background data chores (docs/features/settings.md "Data"): the automatic backup on its
 * interval, the trash auto-purge, and the message after a restore that ran at this start.
 */
export function DataEffects(): null {
  const { t } = useTranslation('settings');

  useEffect(() => {
    let cancelled = false;
    void dataFiles
      .takeRestoreReport()
      .then((report) => {
        if (cancelled || !report) return;
        toast.success(
          t('data.restore.done'),
          report.vaultCopy ? t('data.restore.vault_copy', { path: report.vaultCopy }) : undefined,
        );
      })
      .catch((error: unknown) => {
        logger.error('reading the restore report failed', error);
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  useEffect(() => {
    const check = (): void => {
      runAutoBackupIfDue().catch((error: unknown) => {
        logger.error('automatic backup failed', error);
      });
    };
    const first = window.setTimeout(() => {
      check();
      autoPurgeTrash().catch((error: unknown) => {
        logger.error('trash auto-purge failed', error);
      });
    }, FIRST_CHECK_MS);
    const every = window.setInterval(check, CHECK_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, []);

  return null;
}
