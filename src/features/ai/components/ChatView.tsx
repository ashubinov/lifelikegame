import { useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';
import { Chip } from '@/ui/Chip';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { aiActions } from '../actions';
import { useAiConfigured, useConversation, useMessages, useProposals } from '../hooks';
import { selectStream, useAiUi } from '../store';
import { buildTranscript } from '../transcript';
import { ChatInput } from './ChatInput';
import { ContextBar } from './ContextBar';
import { FailureNotice } from './FailureNotice';
import { AssistantBubble, UserBubble } from './MessageBubble';
import { ProposalCard } from './ProposalCard';
import { ToolActivity } from './ToolActivity';

const NEAR_BOTTOM_PX = 120;

/** A whole conversation: transcript, live answer, proposals, quick replies and the input. */
export function ChatView({ conversationId }: { conversationId: string }): ReactElement {
  const { t } = useTranslation('ai');
  const navigate = useNavigate();
  const conversation = useConversation(conversationId);
  const messages = useMessages(conversationId);
  const proposals = useProposals(conversationId);
  const configured = useAiConfigured();
  const stream = useAiUi(selectStream(conversationId));
  const scroller = useRef<HTMLDivElement>(null);

  const items = useMemo(
    () => buildTranscript(messages ?? [], proposals ?? []),
    [messages, proposals],
  );
  const lastAssistantKey = items.findLast((item) => item.kind === 'assistant')?.key;
  const lastStored = items.at(-1);
  // The streaming bubble goes away once the same text is stored.
  const showLive =
    stream.text.trim() !== '' &&
    !(lastStored?.kind === 'assistant' && lastStored.message.content.trim() === stream.text.trim());
  const quickReplies =
    !stream.running && lastStored?.kind === 'assistant' ? lastStored.quickReplies : [];

  // Follow the answer while it is written, unless the person scrolled up to read.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distance < NEAR_BOTTOM_PX) el.scrollTop = el.scrollHeight;
  }, [items.length, stream.text, stream.running, stream.error]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [conversationId]);

  if (conversation === null) {
    return <EmptyState title={t('conversations.missing')} />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {conversation ? <ContextBar conversation={conversation} /> : null}
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <div className="flex flex-col gap-3.5">
          {items.length === 0 && !stream.running ? (
            <EmptyState
              title={t('empty.title')}
              hint={configured === false ? t('empty.no_provider_hint') : t('empty.hint')}
              action={
                configured === false ? (
                  <Button
                    variant="primary"
                    onClick={() => {
                      void navigate({ to: '/settings', hash: 'ai' });
                    }}
                  >
                    {t('errors.open_settings')}
                  </Button>
                ) : undefined
              }
            />
          ) : null}

          {items.map((item) => {
            switch (item.kind) {
              case 'user':
                return <UserBubble key={item.key} message={item.message} />;
              case 'tools':
                return <ToolActivity key={item.key} runs={item.runs} />;
              case 'switch':
                return (
                  <p key={item.key} className="text-center text-[11.5px] text-text-faint">
                    {t('switch.note', { from: item.from, to: item.to })}
                  </p>
                );
              case 'assistant':
                return (
                  <div key={item.key}>
                    {item.text.trim() !== '' ? (
                      <AssistantBubble
                        text={item.text}
                        message={item.message}
                        canRegenerate={item.key === lastAssistantKey && !stream.running}
                        onRegenerate={(providerId) => {
                          void aiActions.regenerate(conversationId, providerId);
                        }}
                      />
                    ) : null}
                    {item.proposal ? <ProposalCard proposal={item.proposal} /> : null}
                  </div>
                );
            }
          })}

          {stream.running && stream.provider && stream.text.trim() === '' ? (
            <p className="text-[12px] text-text-faint" aria-live="polite">
              {stream.thinking > 0
                ? t('input.thinking_progress', {
                    provider: stream.provider.name,
                    count: stream.thinking,
                  })
                : t('input.thinking', { provider: stream.provider.name })}
            </p>
          ) : null}
          {showLive ? (
            <AssistantBubble
              text={stream.text}
              streaming={stream.running}
              providerLabel={
                stream.provider ? `${stream.provider.name} · ${stream.provider.model}` : undefined
              }
            />
          ) : null}
          {stream.switches.map((item, index) => (
            <p
              key={`${item.from}-${String(index)}`}
              className="text-center text-[11.5px] text-text-faint"
            >
              {t('switch.note', { from: item.from, to: item.to })}
            </p>
          ))}
          {stream.notice ? (
            <Chip className="self-start" tone="warning">
              {t(`notices.${stream.notice}`)}
            </Chip>
          ) : null}
          {stream.error ? (
            <FailureNotice
              error={stream.error}
              onRetry={() => {
                useAiUi.getState().patchStream(conversationId, { error: null });
                void aiActions.retry(conversationId);
              }}
            />
          ) : null}

          {quickReplies.length > 0 ? (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('quick_replies')}>
              {quickReplies.map((reply) => (
                <button
                  key={reply}
                  type="button"
                  onClick={() => {
                    void aiActions.send(conversationId, reply);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-bg-elevated px-2.5 py-1 text-[12px] text-text transition-colors hover:border-accent hover:bg-accent-soft"
                >
                  <Sparkles size={11} className="text-accent" aria-hidden="true" />
                  {reply}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <ChatInput conversationId={conversationId} running={stream.running} />
    </div>
  );
}
