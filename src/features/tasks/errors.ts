import { getI18n } from '@/i18n';
import { logger } from '@/services/logger';
import { VaultError } from '@/services/vault/vaultFs';
import { toast } from '@/ui/toast/toastStore';
import { AchievementError } from '../achievements/service';
import { GoalError } from '../goals/service';
import { HabitError } from '../habits/service';
import { ProfileError } from '../profile/service';
import { SkillError } from '../skills/errors';
import { RecurrenceError } from './recurrenceService';
import { TaskError, type TaskErrorCode } from './service';

function taskMessage(code: TaskErrorCode): string {
  const { t } = getI18n();
  switch (code) {
    case 'invalid_parent':
      return t('tasks:errors.invalid_parent');
    case 'goal_not_found':
      return t('tasks:errors.goal_not_found');
    case 'milestone_not_found':
      return t('tasks:errors.milestone_not_found');
    case 'milestone_mismatch':
      return t('tasks:errors.milestone_mismatch');
    case 'not_found':
    case 'not_open':
      return t('tasks:errors.not_found');
  }
}

/**
 * Surfaces a failed action: a calm error toast for the user, details (never user text) in the
 * log. Business-rule errors get their own message; anything else is the generic one.
 */
export function reportActionError(error: unknown): void {
  const { t } = getI18n();
  if (error instanceof TaskError) {
    logger.warn('task action rejected', { code: error.code });
    toast.error(taskMessage(error.code));
    return;
  }
  if (error instanceof GoalError) {
    logger.warn('goal action rejected', { code: error.code });
    toast.error(t(`goals:errors.${error.code}`));
    return;
  }
  if (error instanceof HabitError) {
    logger.warn('habit action rejected', { code: error.code });
    toast.error(t(`habits:errors.${error.code}`));
    return;
  }
  if (error instanceof SkillError) {
    logger.warn('skill action rejected', { code: error.code });
    toast.error(t(`skills:errors.${error.code}`));
    return;
  }
  if (error instanceof AchievementError) {
    logger.warn('achievement action rejected', { code: error.code });
    toast.error(t(`achievements:errors.${error.code}`));
    return;
  }
  if (error instanceof ProfileError) {
    logger.warn('profile action rejected', { code: error.code });
    toast.error(t(`profile:errors.${error.code}`));
    return;
  }
  if (error instanceof RecurrenceError) {
    logger.warn('recurrence action rejected', { code: error.code });
    toast.error(t(`tasks:recurrence.errors.${error.code}`));
    return;
  }
  if (error instanceof VaultError) {
    logger.warn('vault action rejected', { code: error.code });
    toast.error(t(`notes:errors.${error.code}`));
    return;
  }
  logger.error('task action failed', error);
  toast.error(t('tasks:errors.action_failed'));
}
