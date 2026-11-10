import { useEffect, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { useFormatters } from '@/ui/useFormatters';
import { aiActions } from '../actions';
import { useProviders, useUsage } from '../hooks';

/** Per provider: requests today / limit, tokens, latency, the last error and the cooldown timer. */
export function UsagePanel(): ReactElement {
  const { t } = useTranslation('ai');
  const fmt = useFormatters();
  const providers = useProviders();
  const usage = useUsage();
  // A ticking clock, so a cooldown counts down while the panel is open.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  if (!providers || providers.length === 0) {
    return <p className="py-4 text-[13px] text-text-muted">{t('usage.empty')}</p>;
  }
  const countdown = (until: string): string => {
    const seconds = Math.max(0, Math.round((new Date(until).getTime() - now.getTime()) / 1000));
    return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
  };

  return (
    <div className="py-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-[12.5px]">
          <thead className="text-text-faint">
            <tr>
              <th className="py-1.5 pr-3 font-normal">{t('usage.provider')}</th>
              <th className="px-3 py-1.5 font-normal">{t('usage.requests_today')}</th>
              <th className="px-3 py-1.5 font-normal">{t('usage.requests_month')}</th>
              <th className="px-3 py-1.5 font-normal">{t('usage.tokens')}</th>
              <th className="px-3 py-1.5 font-normal">{t('usage.latency')}</th>
              <th className="py-1.5 pl-3 font-normal">{t('usage.state')}</th>
            </tr>
          </thead>
          <tbody>
            {providers.map((provider) => {
              const row = usage?.get(provider.id);
              const resting =
                provider.cooldownUntil !== null && new Date(provider.cooldownUntil) > now;
              return (
                <tr key={provider.id} className="border-t border-border align-top">
                  <td className="py-2 pr-3 text-text">{provider.name}</td>
                  <td className="tabular px-3 py-2 text-text-muted">
                    {fmt.number(row?.requestsToday ?? 0)}
                    {provider.rpdLimit ? ` / ${fmt.number(provider.rpdLimit)}` : ''}
                  </td>
                  <td className="tabular px-3 py-2 text-text-muted">
                    {fmt.number(row?.requestsMonth ?? 0)}
                  </td>
                  <td className="tabular px-3 py-2 text-text-muted">
                    {t('usage.tokens_in_out', {
                      input: fmt.number(row?.tokensInToday ?? 0),
                      output: fmt.number(row?.tokensOutToday ?? 0),
                    })}
                  </td>
                  <td className="tabular px-3 py-2 text-text-muted">
                    {row?.avgLatencyMs ? t('usage.ms', { ms: fmt.number(row.avgLatencyMs) }) : '—'}
                  </td>
                  <td className="py-2 pl-3 text-text-muted">
                    {resting && provider.cooldownUntil ? (
                      <span className="text-warning">
                        {t('usage.cooldown', { time: countdown(provider.cooldownUntil) })}
                      </span>
                    ) : row?.lastError ? (
                      <span>
                        {t('usage.last_error', {
                          status: row.lastError.status,
                          time: fmt.timestampDate(row.lastError.at),
                        })}
                      </span>
                    ) : (
                      t('usage.ok')
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Button
        className="mt-3"
        size="sm"
        variant="secondary"
        onClick={() => {
          void aiActions.providers.resetCounters();
        }}
      >
        {t('usage.reset')}
      </Button>
    </div>
  );
}
