import { CalendarDays } from 'lucide-react';
import { useRef, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { parseDateText, parseDurationText, parseTimeText } from '@/domain/parse/quickAdd';
import type { LogicalDate } from '@/domain/time';
import { formatWithPattern } from '@/lib/dateFormat';
import { IconButton } from '@/ui/IconButton';
import { ParsedField } from '@/ui/ParsedField';
import { useFormatters } from '@/ui/useFormatters';
import { useSetting } from '../../settings/hooks';

interface BaseProps {
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  onDone?: () => void;
  onInvalid?: (text: string) => void;
}

interface DateFieldProps extends BaseProps {
  value: LogicalDate | null;
  onChange: (value: LogicalDate | null) => void;
  today: LogicalDate;
  /** Show the calendar button (the native date picker). */
  picker?: boolean;
}

/** A date field that understands "завтра", "пт", "12.11", "через 3 дня" and a calendar picker. */
export function DateField({
  value,
  onChange,
  today,
  picker = true,
  ...rest
}: DateFieldProps): ReactElement {
  const { t } = useTranslation('tasks');
  const f = useFormatters();
  const weekStart = useSetting('general.week_start');
  const nativeRef = useRef<HTMLInputElement>(null);

  return (
    <div className="relative">
      <ParsedField
        {...rest}
        value={value}
        format={(date) => f.patternDate(date)}
        // The editable text is always d.m.yyyy, which the parser reads unambiguously.
        editText={(date) => formatWithPattern(date, 'dd.MM.yyyy')}
        parse={(text) => parseDateText(text, { today, weekStart })}
        onCommit={onChange}
        trailing={
          picker ? (
            <IconButton
              size="sm"
              label={t('detail.pick_date')}
              // Do not blur (and so commit) the text field when the calendar is opened.
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                try {
                  nativeRef.current?.showPicker();
                } catch {
                  // Not allowed right now, or unsupported: the typed field still works.
                }
              }}
              icon={<CalendarDays size={14} strokeWidth={1.75} />}
            />
          ) : undefined
        }
      />
      {picker ? (
        <input
          ref={nativeRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={value ?? ''}
          onChange={(event) => {
            onChange(event.target.value === '' ? null : event.target.value);
          }}
          className="pointer-events-none absolute inset-0 -z-10 opacity-0"
        />
      ) : null}
    </div>
  );
}

interface TimeFieldProps extends BaseProps {
  /** `HH:mm` */
  value: string | null;
  onChange: (value: string | null) => void;
}

export function TimeField({ value, onChange, ...rest }: TimeFieldProps): ReactElement {
  const f = useFormatters();
  return (
    <ParsedField
      {...rest}
      value={value}
      format={(time) => f.clock(time)}
      editText={(time) => time}
      parse={parseTimeText}
      onCommit={onChange}
    />
  );
}

interface DurationFieldProps extends BaseProps {
  /** Minutes. */
  value: number | null;
  onChange: (value: number | null) => void;
}

export function DurationField({ value, onChange, ...rest }: DurationFieldProps): ReactElement {
  const f = useFormatters();
  return (
    <ParsedField
      {...rest}
      value={value}
      format={(minutes) => f.duration(minutes)}
      editText={(minutes) => String(minutes)}
      parse={parseDurationText}
      onCommit={onChange}
    />
  );
}
