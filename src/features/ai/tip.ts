/**
 * The tip of the day (docs/features/stats-and-dashboard.md `ai_tip`): one short insight grounded in
 * the last two weeks of statistics, asked for at most once a day and cached in a setting.
 */
import { getLogicalDate } from '@/domain/time';
import { getI18n } from '@/i18n';
import { systemClock, systemTimeZone } from '@/services/clock';
import { setSetting } from '../settings/actions';
import { useSettingsStore } from '../settings/store';
import { getAiRuntime } from './runtime';

let inflight: Promise<string> | null = null;

function todayLogical(): string {
  const settings = useSettingsStore.getState().settings;
  return getLogicalDate(systemClock.now(), settings['general.day_start_hour'], systemTimeZone());
}

/** The tip cached for today, if there is one. */
export function cachedTip(): string | null {
  const cache = useSettingsStore.getState().settings['ai.tip_cache'];
  return cache?.date === todayLogical() ? cache.text : null;
}

/** A tip for today: the cached one, or a fresh one (`force` asks again). Throws if the AI fails. */
export function ensureTip(force = false): Promise<string> {
  if (!force) {
    const cached = cachedTip();
    if (cached) return Promise.resolve(cached);
  }
  inflight ??= (async () => {
    try {
      const request = (getI18n().t as unknown as (key: string) => string)('ai:tip.request');
      const { text } = await getAiRuntime().agent.completeOnce({
        mode: 'tip_of_day',
        text: request,
      });
      const tip = text.replace(/^["“«]+|["”»]+$/g, '').trim();
      if (tip === '') throw new Error('The assistant returned an empty tip');
      await setSetting('ai.tip_cache', { date: todayLogical(), text: tip });
      return tip;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}
