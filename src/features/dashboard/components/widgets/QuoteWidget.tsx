import { RefreshCw } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_QUOTES, MAX_QUOTE_LENGTH, QUOTE_ROTATIONS } from '@/domain/dashboard/widgets';
import { parseQuotes, quoteIndex, rotationSlot } from '@/domain/dashboard/quotes';
import { systemClock } from '@/services/clock';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { Textarea } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { reportFailure } from '../../../settings/components/reportFailure';
import { useSettingBinding } from '../../../settings/hooks';
import { useToday } from '../../../tasks/useToday';
import { useWidgetSettings } from '../../hooks';
import { SettingsRow, WidgetEmpty } from './parts';

/** Counts how many times the dashboard was opened this session ("every open" rotation). */
let opens = 0;

/** One of the user's own quotes; none are fetched from anywhere. */
export function QuoteWidget(): ReactElement {
  const { t } = useTranslation('dashboard');
  const quotes = useSettingBinding('dashboard.quotes').value;
  const [settings] = useWidgetSettings('quote');
  const today = useToday();
  // "Next" only moves within the current rotation period: the counter is tied to its key.
  const periodKey = `${today}|${settings.rotation}`;
  const [pressed, setPressed] = useState({ key: periodKey, count: 0 });
  const bump = pressed.key === periodKey ? pressed.count : 0;
  const [openCounter] = useState(() => {
    opens += 1;
    return opens;
  });

  if (quotes.length === 0) return <WidgetEmpty text={t('quote.empty')} />;
  const hour = systemClock.now().getHours();
  const slot = rotationSlot(settings.rotation, today, hour, openCounter) + bump;
  const quote = quotes[quoteIndex(quotes.length, slot)] ?? quotes[0] ?? '';
  return (
    <figure className="flex h-full items-center gap-3 px-1">
      <blockquote className="min-w-0 flex-1 text-[15px] leading-snug text-text">{quote}</blockquote>
      {quotes.length > 1 ? (
        <IconButton
          label={t('quote.next')}
          icon={<RefreshCw size={14} strokeWidth={1.75} />}
          onClick={() => {
            setPressed({ key: periodKey, count: bump + 1 });
          }}
        />
      ) : null}
    </figure>
  );
}

export function QuoteSettings(): ReactElement {
  const { t } = useTranslation('dashboard');
  const [settings, update] = useWidgetSettings('quote');
  const quotes = useSettingBinding('dashboard.quotes');
  const [draft, setDraft] = useState(quotes.value.join('\n'));

  const parsed = parseQuotes(draft, MAX_QUOTE_LENGTH, MAX_QUOTES);
  const changed = parsed.join('\n') !== quotes.value.join('\n');
  return (
    <div>
      <SettingsRow label={t('quote.settings.rotation')}>
        <SegmentedControl
          aria-label={t('quote.settings.rotation')}
          value={settings.rotation}
          onValueChange={(rotation) => {
            update({ rotation });
          }}
          options={QUOTE_ROTATIONS.map((value) => ({
            value,
            label: t(`quote.settings.rotation_${value}`),
          }))}
        />
      </SettingsRow>
      <label className="mt-1 block text-[13px] text-text-muted">
        {t('quote.settings.list')}
        <Textarea
          className="mt-1.5 min-h-28"
          value={draft}
          placeholder={t('quote.settings.placeholder')}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
      </label>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="tabular text-[12px] text-text-faint">
          {t('quote.settings.count', { count: parsed.length })}
        </span>
        <Button
          size="sm"
          variant="primary"
          disabled={!changed}
          onClick={() => {
            quotes.set(parsed).catch(reportFailure('dashboard.quotes'));
          }}
        >
          {t('quote.settings.save')}
        </Button>
      </div>
    </div>
  );
}
