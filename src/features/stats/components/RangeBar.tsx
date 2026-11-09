import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  STATS_RANGE_PRESETS,
  type DateRange,
  type StatsRangePreset,
  type StatsRangeSpec,
} from '@/domain/stats/range';
import { isLogicalDate } from '@/domain/time';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { TextInput } from '@/ui/Input';
import { useFormatters } from '@/ui/useFormatters';
import { useSettingBinding } from '../../settings/hooks';
import { reportFailure } from '../../settings/components/reportFailure';

interface RangeBarProps {
  /** The resolved span, shown as dates next to the selector. */
  range: DateRange;
  today: string;
}

/** The global period selector and the "compare with the previous period" switch. */
export function RangeBar({ range, today }: RangeBarProps): ReactElement {
  const { t } = useTranslation('stats');
  const f = useFormatters();
  const spec = useSettingBinding('stats.range');
  const compare = useSettingBinding('stats.compare');

  const setSpec = (next: StatsRangeSpec): void => {
    spec.set(next).catch(reportFailure('stats.range'));
  };
  const pick = (preset: StatsRangePreset): void => {
    // Opening "custom" starts from what is on screen.
    setSpec(
      preset === 'custom'
        ? { preset, from: range.from, to: range.to }
        : { preset, from: null, to: null },
    );
  };
  const setEnd = (which: 'from' | 'to', value: string): void => {
    if (!isLogicalDate(value)) return;
    setSpec({ ...spec.value, preset: 'custom', [which]: value });
  };

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <SegmentedControl
        aria-label={t('range.label')}
        value={spec.value.preset}
        onValueChange={pick}
        options={STATS_RANGE_PRESETS.map((preset) => ({
          value: preset,
          label: t(`range.${preset}`),
        }))}
      />
      {spec.value.preset === 'custom' ? (
        <div className="flex items-center gap-2 text-[13px] text-text-muted">
          <label className="flex items-center gap-1.5">
            {t('range.from')}
            <TextInput
              type="date"
              className="w-36"
              value={range.from}
              max={today}
              onChange={(event) => {
                setEnd('from', event.target.value);
              }}
            />
          </label>
          <label className="flex items-center gap-1.5">
            {t('range.to')}
            <TextInput
              type="date"
              className="w-36"
              value={range.to}
              max={today}
              onChange={(event) => {
                setEnd('to', event.target.value);
              }}
            />
          </label>
        </div>
      ) : (
        <span className="tabular text-[13px] text-text-muted">
          {t('range.span', { from: f.patternDate(range.from), to: f.patternDate(range.to) })}
        </span>
      )}
      <label
        className={
          'ml-auto flex items-center gap-2 text-[13px] ' +
          (spec.value.preset === 'all' ? 'text-text-faint' : 'text-text-muted')
        }
        title={spec.value.preset === 'all' ? t('range.compare_all_hint') : undefined}
      >
        <Switch
          checked={compare.value && spec.value.preset !== 'all'}
          disabled={spec.value.preset === 'all'}
          onCheckedChange={(checked) => {
            compare.set(checked).catch(reportFailure('stats.compare'));
          }}
          aria-label={t('range.compare')}
        />
        {t('range.compare')}
      </label>
    </div>
  );
}
