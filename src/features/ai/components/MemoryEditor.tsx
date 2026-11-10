import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { Textarea } from '@/ui/Input';
import { aiActions } from '../actions';
import { useMemoryText } from '../hooks';

/** What the agent knows about the person: one fact per line, fully editable. */
export function MemoryEditor(): ReactElement {
  const { t } = useTranslation('ai');
  const stored = useMemoryText();
  // `null` = untouched: the box shows what is stored, and follows it when a proposal changes it.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? stored ?? '';

  return (
    <div className="py-4">
      <Textarea
        rows={6}
        value={text}
        aria-label={t('memory.label')}
        placeholder={t('memory.placeholder')}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
      />
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="text-[12px] text-text-faint">{t('memory.hint')}</p>
        <Button
          size="sm"
          variant="primary"
          disabled={draft === null}
          onClick={() => {
            void aiActions.memory.set(text).then((ok) => {
              if (ok) setDraft(null);
            });
          }}
        >
          {t('proposal.save')}
        </Button>
      </div>
    </div>
  );
}
