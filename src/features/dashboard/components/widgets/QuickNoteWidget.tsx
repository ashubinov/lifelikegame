import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { Textarea } from '@/ui/Input';
import { toast } from '@/ui/toast/toastStore';
import { notesActions } from '../../../notes/actions';

/** A text box that appends a time-stamped line to today's daily note. */
export function QuickNoteWidget(): ReactElement {
  const { t } = useTranslation('dashboard');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const empty = text.trim().length === 0;

  const submit = async (): Promise<void> => {
    if (empty || saving) return;
    setSaving(true);
    try {
      const path = await notesActions.appendToDaily(text);
      if (path) {
        setText('');
        toast.success(t('quick_note.saved'), path);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="flex h-full flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Textarea
        aria-label={t('quick_note.label')}
        placeholder={t('quick_note.placeholder')}
        value={text}
        rows={3}
        className="min-h-0 flex-1 resize-none"
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void submit();
          }
        }}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] text-text-faint">{t('quick_note.hint')}</span>
        <Button type="submit" variant="primary" size="sm" disabled={empty || saving}>
          {t('quick_note.add')}
        </Button>
      </div>
    </form>
  );
}
