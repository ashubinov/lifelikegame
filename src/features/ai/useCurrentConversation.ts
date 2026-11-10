import { useSetting } from '../settings/hooks';
import { useConversations } from './hooks';
import { useAiUi } from './store';

/**
 * The conversation that is open: the one picked in this session, or the one the person left open
 * last time (so a chat can be continued after a restart). `null` shows the start screen.
 */
export function useCurrentConversationId(): string | null {
  const activeId = useAiUi((state) => state.activeId);
  const saved = useSetting('ai.active_conversation');
  const conversations = useConversations();
  if (activeId) return activeId;
  if (saved && conversations?.some((conversation) => conversation.id === saved)) return saved;
  return null;
}
