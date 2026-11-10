import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Textarea } from '@/ui/Input';
import { aiActions } from '../actions';
import { useAskAi, type AskRequest } from '../askStore';

/** The question and its field. It mounts when the dialog opens, so the text starts empty every time. */
function AskForm({ request, onClose }: { request: AskRequest; onClose: () => void }): ReactElement {
  const { t } = useTranslation('ai');
  const [text, setText] = useState('');
  const kind = request.mode === 'skill_tree_builder' ? 'tree' : 'goal';

  const submit = (): void => {
    const value = text.trim();
    if (value === '') return;
    onClose();
    void aiActions.start({
      mode: request.mode,
      contextType: request.contextType,
      contextId: request.contextId,
      text: t(kind === 'tree' ? 'entry.build_tree' : 'entry.new_goal', { text: value }),
    });
  };

  return (
    <form
      className="mt-3 flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Textarea
        autoFocus
        rows={3}
        value={text}
        aria-label={t(`ask.${kind}.title`)}
        placeholder={t(`ask.${kind}.placeholder`)}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submit();
          }
        }}
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('ask.cancel')}
        </Button>
        <Button variant="primary" type="submit" disabled={text.trim() === ''}>
          {t('ask.start')}
        </Button>
      </div>
    </form>
  );
}

/** "What do you want to achieve / learn?" — then the AI starts with that as the first message. */
export function AskAiDialog(): ReactElement {
  const { t } = useTranslation('ai');
  const request = useAskAi((state) => state.request);
  const close = useAskAi((state) => state.close);
  const kind = request?.mode === 'skill_tree_builder' ? 'tree' : 'goal';

  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={t(`ask.${kind}.title`)}
      description={t(`ask.${kind}.hint`)}
      showTitle
    >
      {request ? <AskForm request={request} onClose={close} /> : null}
    </Dialog>
  );
}
