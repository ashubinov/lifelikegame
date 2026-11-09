import { useState, type ReactElement, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { parseQuickAdd } from '@/domain/parse/quickAdd';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextInput } from '@/ui/Input';
import { useFormatters } from '@/ui/useFormatters';
import { useSetting } from '../../settings/hooks';
import { taskActions } from '../../tasks/actions';
import { useToday } from '../../tasks/useToday';
import { useCalendarUi, type QuickAddPreset } from '../store';

/** A click on an empty slot opens this, pre-filled with that day and time (calendar.md). */
export function CalendarQuickAdd(): ReactElement {
  const preset = useCalendarUi((state) => state.quickAdd);
  const close = useCalendarUi((state) => state.closeQuickAdd);
  const { t } = useTranslation('calendar');
  return (
    <Dialog
      open={preset !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={t('quick_add.title')}
      showTitle
      className="w-[400px]"
    >
      {preset ? <QuickAddForm preset={preset} onClose={close} /> : null}
    </Dialog>
  );
}

function QuickAddForm({
  preset,
  onClose,
}: {
  preset: QuickAddPreset;
  onClose: () => void;
}): ReactElement {
  const { t } = useTranslation(['calendar', 'common']);
  const f = useFormatters();
  const today = useToday();
  const weekStart = useSetting('general.week_start');
  const defaultDuration = useSetting('calendar.default_duration_minutes');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const when = preset.time
    ? `${f.longDate(preset.date)}, ${f.clock(preset.time)}`
    : f.longDate(preset.date);

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (text.trim() === '' || busy) return;
    const parsed = parseQuickAdd(text, {
      today,
      weekStart,
      links: { goals: false, skills: false },
    });
    if (parsed.title.trim() === '') return;
    setBusy(true);
    // The slot decides the day and time unless the text says otherwise ("завтра в 18:00").
    const scheduledDate = parsed.scheduledDate ?? preset.date;
    const scheduledTime = parsed.scheduledTime ?? (parsed.scheduledDate ? null : preset.time);
    const created = await taskActions.create({
      title: parsed.title,
      scheduledDate,
      scheduledTime,
      durationMinutes: scheduledTime ? (parsed.durationMinutes ?? defaultDuration) : null,
      estimateMinutes: parsed.durationMinutes,
      dueDate: parsed.dueDate,
      difficulty: parsed.difficulty ?? undefined,
      priority: parsed.priority ?? undefined,
      tags: parsed.tags,
    });
    setBusy(false);
    if (created) onClose();
  };

  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
      className="flex flex-col gap-3"
    >
      <p className="-mt-1 text-[13px] text-text-muted">{when}</p>
      <TextInput
        autoFocus
        value={text}
        aria-label={t('calendar:quick_add.name')}
        placeholder={t('calendar:quick_add.placeholder')}
        onChange={(event) => {
          setText(event.target.value);
        }}
        maxLength={500}
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('common:cancel')}
        </Button>
        <Button variant="primary" type="submit" disabled={text.trim() === '' || busy}>
          {t('calendar:quick_add.create')}
        </Button>
      </div>
    </form>
  );
}
