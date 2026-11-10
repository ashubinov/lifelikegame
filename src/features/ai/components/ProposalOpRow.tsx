import { Pencil } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProposalOperation } from '@/domain/ai/operations';
import { cn } from '@/lib/cn';
import { Checkbox } from '@/ui/Checkbox';
import { IconButton } from '@/ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/Popover';
import { useFormatters } from '@/ui/useFormatters';
import { describeOperation } from '../describeOperation';
import { OPERATION_FIELDS } from '../operationFields';
import { OperationEditor } from './OperationEditor';

interface ProposalOpRowProps {
  op: ProposalOperation;
  checked: boolean;
  /** Editing and ticking are only possible while the proposal waits for a decision. */
  interactive: boolean;
  /** Why this row will not run (a skipped operation after an apply). */
  note?: string | undefined;
  /** Temp id → name, so a prerequisite reads with skill names. */
  names: ReadonlyMap<string, string>;
  onToggle: (checked: boolean) => void;
  onSave: (op: ProposalOperation) => Promise<string | null>;
}

/** One operation of a proposal: a checkbox, what it does, and a pencil that edits it. */
export function ProposalOpRow({
  op,
  checked,
  interactive,
  note,
  names,
  onToggle,
  onSave,
}: ProposalOpRowProps): ReactElement {
  const { t } = useTranslation('ai');
  const [editing, setEditing] = useState(false);
  const fmt = useFormatters();
  const line = describeOperation(op, t, { shortDate: fmt.shortDate, names });
  const editable = interactive && (OPERATION_FIELDS[op.op]?.length ?? 0) > 0;

  return (
    <li className="flex items-start gap-2.5 py-1.5">
      <Checkbox
        checked={checked}
        disabled={!interactive}
        label={line.title}
        size="sm"
        onCheckedChange={(next) => {
          onToggle(next);
        }}
        className="mt-0.5"
      />
      <div className={cn('min-w-0 flex-1', !checked && 'opacity-55')}>
        <p className="text-[13px] leading-snug break-words text-text">{line.title}</p>
        {line.details.length > 0 ? (
          <p className="mt-0.5 text-[11.5px] leading-snug break-words text-text-muted">
            {line.details.join(' · ')}
          </p>
        ) : null}
        {note ? <p className="mt-0.5 text-[11.5px] text-warning">{note}</p> : null}
      </div>
      {editable ? (
        <Popover open={editing} onOpenChange={setEditing}>
          <PopoverTrigger asChild>
            <IconButton
              label={t('proposal.edit')}
              size="sm"
              icon={<Pencil size={13} strokeWidth={1.75} />}
            />
          </PopoverTrigger>
          <PopoverContent align="end" className="p-3">
            <OperationEditor
              op={op}
              onCancel={() => {
                setEditing(false);
              }}
              onSave={async (next) => {
                const message = await onSave(next);
                if (message === null) setEditing(false);
                return message;
              }}
            />
          </PopoverContent>
        </Popover>
      ) : null}
    </li>
  );
}
