import type { Settings } from '@/domain/settings/schema';
import { getLogicalDate, type Clock, type LogicalDate } from '@/domain/time';
import { useSettingsStore } from '@/features/settings/store';
import { systemClock, systemTimeZone } from './clock';

/** The user's current logical date (respects `general.day_start_hour`). */
export function currentLogicalDate(
  clock: Clock = systemClock,
  settings: Settings = useSettingsStore.getState().settings,
): LogicalDate {
  return getLogicalDate(clock.now(), settings['general.day_start_hour'], systemTimeZone());
}
