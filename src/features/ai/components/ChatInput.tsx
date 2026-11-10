import { ArrowUp, Square } from 'lucide-react';
import { useEffect, useRef, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/ui/IconButton';
import { aiActions } from '../actions';
import { useAiUi } from '../store';

const MAX_HEIGHT = 160;

/** The message box. Enter sends, Shift+Enter starts a new line, Stop cancels a running answer. */
export function ChatInput({
  conversationId,
  running,
}: {
  conversationId: string;
  running: boolean;
}): ReactElement {
  const { t } = useTranslation('ai');
  const draft = useAiUi((state) => state.drafts[conversationId] ?? '');
  const focusTick = useAiUi((state) => state.focusTick);
  const setDraft = useAiUi((state) => state.setDraft);
  const ref = useRef<HTMLTextAreaElement>(null);

  // Grow with the text, up to a limit.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${String(Math.min(el.scrollHeight, MAX_HEIGHT))}px`;
  }, [draft]);

  useEffect(() => {
    if (focusTick === 0) return;
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [focusTick]);

  const submit = (): void => {
    const text = draft.trim();
    if (text === '' || running) return;
    void aiActions.send(conversationId, text);
  };

  return (
    <div className="border-t border-border p-2.5">
      <div className="flex items-end gap-2 rounded-lg border border-border bg-bg-sunken px-2.5 py-1.5 focus-within:border-accent">
        <textarea
          ref={ref}
          rows={1}
          value={draft}
          aria-label={t('input.label')}
          placeholder={t('input.placeholder')}
          onChange={(event) => {
            setDraft(conversationId, event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          className="max-h-40 min-h-7 flex-1 resize-none bg-transparent py-1 text-[13px] text-text outline-none placeholder:text-text-faint"
        />
        {running ? (
          <IconButton
            label={t('input.stop')}
            variant="ghost"
            onClick={() => {
              aiActions.stop(conversationId);
            }}
            icon={<Square size={14} fill="currentColor" />}
          />
        ) : (
          <IconButton
            label={t('input.send')}
            shortcut="Enter"
            disabled={draft.trim() === ''}
            onClick={submit}
            icon={<ArrowUp size={15} strokeWidth={2} />}
          />
        )}
      </div>
    </div>
  );
}
