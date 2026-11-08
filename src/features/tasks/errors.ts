import { getI18n } from '@/i18n';
import { logger } from '@/services/logger';
import { toast } from '@/ui/toast/toastStore';
import { TaskError } from './service';

/**
 * Surfaces a failed action: a calm error toast for the user, details (never user text) in the
 * log. Business-rule errors get their own message; anything else is the generic one.
 */
export function reportActionError(error: unknown): void {
  const { t } = getI18n();
  if (error instanceof TaskError) {
    logger.warn('task action rejected', { code: error.code });
    toast.error(
      error.code === 'invalid_parent'
        ? t('tasks:errors.invalid_parent')
        : t('tasks:errors.not_found'),
    );
    return;
  }
  logger.error('task action failed', error);
  toast.error(t('tasks:errors.action_failed'));
}
