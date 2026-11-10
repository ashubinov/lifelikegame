import { ChevronRight, Eye, X } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { AiConversation } from '@/domain/ai/types';
import { cn } from '@/lib/cn';
import { Chip } from '@/ui/Chip';
import { IconButton } from '@/ui/IconButton';
import { useSetting } from '../../settings/hooks';
import { aiActions } from '../actions';
import { useContextName, useOutgoingPreview } from '../hooks';

/** The context chip ("Контекст: Цель «Rust Backend»", removable) and the "what is sent" panel. */
export function ContextBar({
  conversation,
}: {
  conversation: AiConversation;
}): ReactElement | null {
  const { t } = useTranslation('ai');
  const showPreview = useSetting('ai.show_context_preview');
  const [open, setOpen] = useState(false);
  const name = useContextName(conversation);
  const preview = useOutgoingPreview(conversation, open && showPreview);
  const hasContext = conversation.contextType !== null && conversation.contextId !== null;

  if (!hasContext && !showPreview) return null;
  return (
    <div className="border-b border-border px-3 py-1.5 text-[12px]">
      <div className="flex items-center gap-2">
        {hasContext ? (
          <Chip tone="accent" className="h-6 max-w-full gap-1.5 pr-0.5">
            <span className="truncate">
              {t('context.chip', {
                kind: t(`context.kinds.${conversation.contextType ?? 'goal'}`),
                name: name ?? '…',
              })}
            </span>
            <IconButton
              size="sm"
              label={t('context.remove')}
              className="size-4"
              onClick={() => {
                void aiActions.removeContext(conversation.id);
              }}
              icon={<X size={11} />}
            />
          </Chip>
        ) : null}
        {showPreview ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              setOpen((value) => !value);
            }}
            className="ml-auto flex items-center gap-1 text-text-faint hover:text-text"
          >
            <Eye size={12} aria-hidden="true" />
            {t('context.what_is_sent')}
            <ChevronRight size={12} className={cn('transition-transform', open && 'rotate-90')} />
          </button>
        ) : null}
      </div>
      {open && showPreview ? (
        <div className="mt-2 flex flex-col gap-2 rounded-md bg-bg-sunken p-2.5 text-text-muted">
          {preview ? (
            <>
              <p>
                {t('context.tokens', { count: preview.contextTokens })}
                {' · '}
                {preview.notesContentShared ? t('context.notes_shared') : t('context.notes_hidden')}
                {' · '}
                {preview.reviewsShared ? t('context.reviews_shared') : t('context.reviews_hidden')}
              </p>
              <pre className="max-h-48 overflow-auto font-mono text-[11px] whitespace-pre-wrap">
                {JSON.stringify(JSON.parse(preview.contextJson), null, 2)}
              </pre>
              {preview.memory ? (
                <div>
                  <p className="text-text">{t('context.memory')}</p>
                  <pre className="font-mono text-[11px] whitespace-pre-wrap">{preview.memory}</pre>
                </div>
              ) : null}
              <p>
                {t('context.tools')}: {preview.tools.join(', ') || '—'}
              </p>
            </>
          ) : (
            <p>{t('context.loading')}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
