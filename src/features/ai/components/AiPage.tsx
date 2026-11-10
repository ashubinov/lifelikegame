import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { useCurrentConversationId } from '../useCurrentConversation';
import { ChatView } from './ChatView';
import { ConversationList } from './ConversationList';
import { StartScreen } from './StartScreen';

/** The AI as a full page: history on the left, the conversation on the right. */
export function AiPage(): ReactElement {
  const { t } = useTranslation('ai');
  const currentId = useCurrentConversationId();
  return (
    <div className="flex h-[calc(100vh-8.5rem)] min-h-96 flex-col">
      <h1 className="mb-4 text-[24px] text-text">{t('page.title')}</h1>
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-bg-elevated">
        <ConversationList className="w-64 shrink-0 border-r border-border" />
        <div className="min-w-0 flex-1">
          {currentId ? <ChatView key={currentId} conversationId={currentId} /> : <StartScreen />}
        </div>
      </div>
    </div>
  );
}
