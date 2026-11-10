import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProposalOperation } from '@/domain/ai/operations';
import { Button } from '@/ui/Button';
import { NativeSelect, TextInput, Textarea } from '@/ui/Input';
import {
  OPERATION_FIELDS,
  fieldText,
  getField,
  parseFieldInput,
  setField,
  type FieldSpec,
} from '../operationFields';

interface OperationEditorProps {
  op: ProposalOperation;
  /** Resolves with an error text when the edit is not valid. */
  onSave: (op: ProposalOperation) => Promise<string | null>;
  onCancel: () => void;
}

/** The form behind a row's pencil: the fields the manual forms have, for one operation. */
export function OperationEditor({ op, onSave, onCancel }: OperationEditorProps): ReactElement {
  const { t } = useTranslation('ai');
  const specs = OPERATION_FIELDS[op.op] ?? [];
  const [draft, setDraft] = useState<ProposalOperation>(op);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const label = (spec: FieldSpec): string =>
    (t as unknown as (key: string) => string)(`proposal.fields.${spec.key.replace('patch.', '')}`);

  const update = (spec: FieldSpec, text: string): void => {
    setDraft((current) => setField(current, spec.key, parseFieldInput(spec, text)));
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    const message = await onSave(draft);
    setSaving(false);
    if (message) setError(message);
  };

  return (
    <form
      className="flex w-[300px] flex-col gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {specs.length === 0 ? (
        <p className="text-[12px] text-text-muted">{t('proposal.nothing_to_edit')}</p>
      ) : null}
      {specs.map((spec) => {
        const value = getField(draft, spec.key);
        const id = `op-field-${spec.key}`;
        return (
          <label
            key={spec.key}
            htmlFor={id}
            className="flex flex-col gap-1 text-[12px] text-text-muted"
          >
            {label(spec)}
            {spec.kind === 'textarea' ? (
              <Textarea
                id={id}
                rows={3}
                value={fieldText(value)}
                onChange={(event) => {
                  update(spec, event.target.value);
                }}
              />
            ) : spec.kind === 'select' ? (
              <NativeSelect
                id={id}
                value={fieldText(value)}
                onChange={(event) => {
                  update(spec, event.target.value);
                }}
              >
                {spec.required ? null : <option value="">—</option>}
                {(spec.options ?? []).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </NativeSelect>
            ) : spec.kind === 'bool' ? (
              <input
                id={id}
                type="checkbox"
                className="size-4 accent-[var(--accent)]"
                checked={value === true}
                onChange={(event) => {
                  setDraft((current) =>
                    setField(current, spec.key, event.target.checked ? true : undefined),
                  );
                }}
              />
            ) : (
              <TextInput
                id={id}
                type={spec.kind === 'number' ? 'number' : spec.kind}
                min={spec.kind === 'number' ? 0 : undefined}
                value={fieldText(value)}
                onChange={(event) => {
                  update(spec, event.target.value);
                }}
              />
            )}
          </label>
        );
      })}
      {error ? (
        <p role="alert" className="text-[12px] text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t('proposal.cancel')}
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={saving || specs.length === 0}>
          {t('proposal.save')}
        </Button>
      </div>
    </form>
  );
}
