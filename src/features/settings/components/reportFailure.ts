import { logger } from '@/services/logger';

/** Never let a failed write be silent: the store has already rolled back, so just record it. */
export function reportFailure(what: string): (error: unknown) => void {
  return (error) => {
    logger.error(`failed to save setting: ${what}`, error);
  };
}
