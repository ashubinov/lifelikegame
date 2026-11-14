import { useNavigate } from '@tanstack/react-router';
import { ChevronDown, ClipboardPaste, Maximize2, Plus } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { useShellStore } from '@/app/shell/shellStore';
import { IconButton } from '@/ui/IconButton';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from '@/ui/DropdownMenu';
import { setSetting } from '../../settings/actions';
import { aiActions } from '../actions';
import { useConversations } from '../hooks';
import { useCurrentConversationId } from '../useCurrentConversation';
import { useAiUi } from '../store';
import { ChatView } from './ChatView';
import { PastePlanDialog } from './PastePlanDialog';
import { StartScreen } from './StartScreen';

/** The AI agent in the right panel (Ctrl+J), available on every screen. */
export function AiPanel(): ReactElement {
  const { t } = useTranslation('ai');
  const navigate = useNavigate();
  const conversations = useConversations();
  const currentId = useCurrentConversationId();
  const current = conversations?.find((conversation) => conversation.id === currentId);
  const [pasteOpen, setPasteOpen] = useState(false);

  const startNew = (): void => {
    useAiUi.getState().setActive(null);
    void setSetting('ai.active_conversation', null).catch(() => undefined);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1.5">
        <MenuRoot>
          <MenuTrigger asChild>
            <button
              type="button"
              aria-label={t('conversations.title')}
              className="flex min-w-0 flex-1 items-center gap-1 rounded-md px-2 py-1 text-left text-[12.5px] text-text hover:bg-bg-hover"
            >
              <span className="truncate">
                {current?.title === undefined || current.title === ''
                  ? t('conversations.new')
                  : current.title}
              </span>
              <ChevronDown size={12} className="shrink-0 text-text-faint" aria-hidden="true" />
            </button>
          </MenuTrigger>
          <MenuContent align="start" className="max-h-72 w-64 overflow-y-auto">
            {(conversations ?? []).slice(0, 12).map((conversation) => (
              <MenuItem
                key={conversation.id}
                onSelect={() => {
                  aiActions.open(conversation.id);
                }}
              >
                {conversation.title || t('conversations.untitled')}
              </MenuItem>
            ))}
            {(conversations?.length ?? 0) === 0 ? (
              <p className="px-2.5 py-2 text-[12px] text-text-faint">{t('conversations.empty')}</p>
            ) : null}
          </MenuContent>
        </MenuRoot>
        <IconButton
          size="sm"
          label={t('conversations.new')}
          onClick={startNew}
          icon={<Plus size={14} />}
        />
        <IconButton
          size="sm"
          label={t('paste_plan.button')}
          onClick={() => {
            setPasteOpen(true);
          }}
          icon={<ClipboardPaste size={13} />}
        />
        <IconButton
          size="sm"
          label={t('panel.open_page')}
          onClick={() => {
            useShellStore.getState().setRightPanelOpen(false);
            void navigate({ to: '/ai' });
          }}
          icon={<Maximize2 size={13} />}
        />
      </div>
      <div className="min-h-0 flex-1">
        {currentId ? <ChatView key={currentId} conversationId={currentId} /> : <StartScreen />}
      </div>
      <PastePlanDialog open={pasteOpen} onOpenChange={setPasteOpen} />
    </div>
  );
}
