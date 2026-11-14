import { Check, ClipboardCopy } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { problemsForModel, type PastedPlanProblem } from '@/domain/ai/pastedPlan';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Textarea } from '@/ui/Input';
import { aiActions } from '../actions';

interface PastePlanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Copies the clipboard text and flips a "copied" flag for a moment. */
function useCopy(): [string | null, (key: string, text: string) => void] {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (key: string, text: string): void => {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(key);
        window.setTimeout(() => {
          setCopied((current) => (current === key ? null : current));
        }, 1500);
      })
      .catch(() => undefined);
  };
  return [copied, copy];
}

/**
 * "Вставить план": the instruction for any chatbot site goes to the clipboard, its JSON answer comes
 * back here and opens as a regular proposal card (docs/ai/tools-and-proposals.md "Pasted plans").
 */
export function PastePlanDialog({ open, onOpenChange }: PastePlanDialogProps): ReactElement | null {
  // Mounted only while open, so every opening starts clean.
  return open ? <PastePlanBody onOpenChange={onOpenChange} /> : null;
}

function PastePlanBody({ onOpenChange }: Omit<PastePlanDialogProps, 'open'>): ReactElement {
  const { t } = useTranslation(['ai', 'common']);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<PastedPlanProblem[]>([]);
  const [copied, copy] = useCopy();

  const copyPrompt = async (): Promise<void> => {
    const prompt = await aiActions.pastedPlan.prompt();
    if (prompt) copy('prompt', prompt);
  };

  const submit = async (): Promise<void> => {
    setBusy(true);
    const outcome = await aiActions.pastedPlan.add(text);
    setBusy(false);
    if (!outcome) return;
    if (outcome.ok) onOpenChange(false);
    else setProblems(outcome.problems);
  };

  const describe = (problem: PastedPlanProblem): string => {
    switch (problem.code) {
      case 'invalid_operation':
        return t('paste_plan.problems.invalid_operation', {
          index: problem.index + 1,
          op: problem.op,
          detail: problem.detail,
        });
      case 'not_json':
      case 'invalid_plan':
        return t(`paste_plan.problems.${problem.code}`, { detail: problem.detail });
      case 'too_many':
        return t('paste_plan.problems.too_many', { count: problem.count });
      default:
        return t(`paste_plan.problems.${problem.code}`);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      title={t('paste_plan.title')}
      description={t('paste_plan.description')}
      showTitle
      className="w-[560px]"
    >
      <div className="flex flex-col gap-4 text-[13px]">
        <section className="flex flex-col gap-2">
          <p className="text-text">{t('paste_plan.step_prompt')}</p>
          <div>
            <Button
              size="sm"
              onClick={() => {
                void copyPrompt();
              }}
            >
              {copied === 'prompt' ? (
                <Check size={13} aria-hidden="true" />
              ) : (
                <ClipboardCopy size={13} aria-hidden="true" />
              )}
              {copied === 'prompt' ? t('paste_plan.copied') : t('paste_plan.copy_prompt')}
            </Button>
          </div>
          <p className="text-[12px] text-text-faint">{t('paste_plan.privacy')}</p>
        </section>

        <section className="flex flex-col gap-2">
          <label htmlFor="paste-plan-text" className="text-text">
            {t('paste_plan.step_answer')}
          </label>
          <Textarea
            id="paste-plan-text"
            value={text}
            spellCheck={false}
            placeholder={t('paste_plan.placeholder')}
            onChange={(event) => {
              setText(event.target.value);
              if (problems.length > 0) setProblems([]);
            }}
            className="h-44 font-mono text-[12px]"
          />
        </section>

        {problems.length > 0 ? (
          <section
            role="alert"
            className="flex flex-col gap-2 rounded-lg border border-danger/40 bg-danger-soft p-3"
          >
            <p className="font-medium text-danger">{t('paste_plan.errors_title')}</p>
            <ul className="max-h-36 list-disc overflow-y-auto pl-4 text-[12px] break-words text-text">
              {problems.slice(0, 12).map((problem, index) => (
                <li key={index}>{describe(problem)}</li>
              ))}
            </ul>
            <p className="text-[12px] text-text-muted">{t('paste_plan.errors_hint')}</p>
            <div>
              <Button
                size="sm"
                onClick={() => {
                  copy('errors', problemsForModel(problems));
                }}
              >
                {copied === 'errors' ? (
                  <Check size={13} aria-hidden="true" />
                ) : (
                  <ClipboardCopy size={13} aria-hidden="true" />
                )}
                {copied === 'errors' ? t('paste_plan.copied') : t('paste_plan.copy_errors')}
              </Button>
            </div>
          </section>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common:cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={busy || text.trim() === ''}
            onClick={() => {
              void submit();
            }}
          >
            {busy ? t('paste_plan.checking') : t('paste_plan.submit')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
