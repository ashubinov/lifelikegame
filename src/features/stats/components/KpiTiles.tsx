import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { Delta, Kpi, KpiId } from '@/domain/stats/types';
import { cn } from '@/lib/cn';
import { useFormatters } from '@/ui/useFormatters';
import { deltaTone } from '../format';

/** "+12 %" for counts, "+5 п. п." for the completion rate (a share of a share). */
function DeltaBadge({ id, delta }: { id: KpiId; delta: Delta | null }): ReactElement | null {
  const { t } = useTranslation('stats');
  const f = useFormatters();
  const tone = deltaTone(delta);
  if (!delta || tone === 'none') return null;
  const sign = delta.abs > 0 ? '+' : delta.abs < 0 ? '−' : '';
  let text: string;
  if (id === 'completion_rate') {
    text = t('kpi.delta_points', {
      value: `${sign}${f.number(Math.round(Math.abs(delta.abs) * 100))}`,
    });
  } else if (delta.pct === null) {
    text = `${sign}${f.number(Math.round(Math.abs(delta.abs) * 10) / 10)}`;
  } else {
    text = t('kpi.delta_percent', {
      value: `${sign}${f.number(Math.round(Math.abs(delta.pct) * 100))}`,
    });
  }
  const Icon = tone === 'up' ? ArrowUpRight : tone === 'down' ? ArrowDownRight : Minus;
  return (
    <span
      title={t('kpi.vs_previous')}
      className={cn(
        'tabular inline-flex items-center gap-0.5 text-[12px]',
        tone === 'up' && 'text-success',
        tone === 'down' && 'text-danger',
        tone === 'flat' && 'text-text-faint',
      )}
    >
      <Icon size={13} strokeWidth={1.75} aria-hidden="true" />
      {text}
    </span>
  );
}

function valueText(kpi: Kpi, f: ReturnType<typeof useFormatters>): string {
  if (kpi.id === 'completion_rate') return `${f.number(Math.round(kpi.value * 100))} %`;
  if (kpi.id === 'focus_hours') return f.number(kpi.value);
  return f.number(Math.round(kpi.value));
}

/** The eight headline numbers of the period, each with its change against the previous one. */
export function KpiTiles({
  kpis,
  compared,
}: {
  kpis: readonly Kpi[];
  compared: boolean;
}): ReactElement {
  const { t } = useTranslation('stats');
  const f = useFormatters();
  return (
    <ul aria-label={t('kpi.title')} className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {kpis.map((kpi) => (
        <li key={kpi.id} className="rounded-lg border border-border bg-bg-elevated p-3.5">
          <div className="text-[12px] text-text-muted">{t(`kpi.${kpi.id}`)}</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="tabular text-[24px] leading-none text-text">{valueText(kpi, f)}</span>
            {kpi.id === 'streak' ? (
              <span className="text-[12px] text-text-faint">
                {t('kpi.days_unit', { count: kpi.value })}
              </span>
            ) : null}
          </div>
          <div className="mt-1.5 h-4">
            {compared ? <DeltaBadge id={kpi.id} delta={kpi.delta} /> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
