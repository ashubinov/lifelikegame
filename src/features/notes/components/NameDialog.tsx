import { useState, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextInput } from '@/ui/Input';

interface NameDialogProps {
  open: boolean;
  title: string;
  label: string;
  initial?: string;
  confirmLabel: string;
  /** Extra content under the field (a folder picker, a hint). */
  children?: ReactNode;
  onSubmit: (value: string) => void;
  onClose: () => void;
}

interface FormProps extends Omit<NameDialogProps, 'open' | 'title'> {
  initial: string;
}

/** The form lives inside the dialog content, so its field starts fresh every time it opens. */
function NameForm({
  label,
  initial,
  confirmLabel,
  children,
  onSubmit,
  onClose,
}: FormProps): ReactElement {
  const { t } = useTranslation('notes');
  const [value, setValue] = useState(initial);

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    const trimmed = value.trim();
    if (trimmed === '') return;
    onSubmit(trimmed);
  };

  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-[12px] text-text-muted">
        {label}
        <TextInput
          autoFocus
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
          }}
          onFocus={(event) => {
            event.target.select();
          }}
          className="text-[14px]"
        />
      </label>
      {children}
      <div className="mt-1 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" variant="primary" disabled={value.trim() === ''}>
          {confirmLabel}
        </Button>
      </div>
    </form>
  );
}

/** A one-field dialog: "New note", "Rename", "New folder". */
export function NameDialog({
  open,
  title,
  initial = '',
  onClose,
  ...rest
}: NameDialogProps): ReactElement {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={title}
      showTitle
    >
      <NameForm initial={initial} onClose={onClose} {...rest} />
    </Dialog>
  );
}
