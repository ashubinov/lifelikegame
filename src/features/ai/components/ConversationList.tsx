import { Archive, ArchiveRestore, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { IconButton } from '@/ui/IconButton';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from '@/ui/DropdownMenu';
import { TextInput } from '@/ui/Input';
import { useFormatters } from '@/ui/useFormatters';
import { aiActions } from '../actions';
import { useConversations } from '../hooks';
import { useAiUi } from '../store';
import { setSetting } from '../../settings/actions';

/** History: open, rename, archive and delete conversations. */
export function ConversationList({ className }: { className?: string }): ReactElement {
  const { t } = useTranslation('ai');
  const fmt = useFormatters();
  const [showArchived, setShowArchived] = useState(false);
  const conversations = useConversations(showArchived);
  const activeId = useAiUi((state) => state.activeId);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const startNew = (): void => {
    useAiUi.getState().setActive(null);
    void setSetting('ai.active_conversation', null).catch(() => undefined);
  };

  return (
    <nav aria-label={t('conversations.title')} className={cn('flex min-h-0 flex-col', className)}>
      <div className="flex items-center gap-2 px-3 py-2">
        <h2 className="flex-1 text-[12px] tracking-wide text-text-faint uppercase">
          {showArchived ? t('conversations.archived') : t('conversations.title')}
        </h2>
        <IconButton
          size="sm"
          label={showArchived ? t('conversations.show_active') : t('conversations.show_archived')}
          onClick={() => {
            setShowArchived((value) => !value);
          }}
          icon={showArchived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
        />
        <IconButton
          size="sm"
          label={t('conversations.new')}
          onClick={startNew}
          icon={<Plus size={14} />}
        />
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {conversations?.length === 0 ? (
          <li className="px-2 py-3 text-[12px] text-text-faint">{t('conversations.empty')}</li>
        ) : null}
        {conversations?.map((conversation) => (
          <li key={conversation.id} className="group relative">
            <button
              type="button"
              aria-current={activeId === conversation.id ? 'true' : undefined}
              onClick={() => {
                aiActions.open(conversation.id);
              }}
              className={cn(
                'flex w-full flex-col rounded-md px-2.5 py-1.5 pr-8 text-left transition-colors hover:bg-bg-hover',
                activeId === conversation.id && 'bg-bg-active',
              )}
            >
              <span className="truncate text-[13px] text-text">
                {conversation.title || t('conversations.untitled')}
              </span>
              <span className="text-[11px] text-text-faint">
                {t(`modes.${conversation.mode}`)} · {fmt.timestampDate(conversation.updatedAt)}
              </span>
            </button>
            <span className="absolute top-1 right-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
              <MenuRoot>
                <MenuTrigger asChild>
                  <IconButton
                    size="sm"
                    label={t('conversations.actions')}
                    icon={<MoreHorizontal size={14} />}
                  />
                </MenuTrigger>
                <MenuContent>
                  <MenuItem
                    icon={<Pencil size={13} />}
                    onSelect={() => {
                      setRenaming({ id: conversation.id, title: conversation.title });
                    }}
                  >
                    {t('conversations.rename')}
                  </MenuItem>
                  <MenuItem
                    icon={showArchived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
                    onSelect={() => {
                      void aiActions.archive(conversation.id, !showArchived);
                    }}
                  >
                    {showArchived ? t('conversations.unarchive') : t('conversations.archive')}
                  </MenuItem>
                  <MenuItem
                    icon={<Trash2 size={13} />}
                    tone="danger"
                    onSelect={() => {
                      setDeleting(conversation.id);
                    }}
                  >
                    {t('conversations.delete')}
                  </MenuItem>
                </MenuContent>
              </MenuRoot>
            </span>
          </li>
        ))}
      </ul>

      <Dialog
        open={renaming !== null}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
        title={t('conversations.rename')}
        showTitle
      >
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (renaming) void aiActions.rename(renaming.id, renaming.title);
            setRenaming(null);
          }}
        >
          <TextInput
            autoFocus
            value={renaming?.title ?? ''}
            aria-label={t('conversations.rename')}
            onChange={(event) => {
              setRenaming((current) =>
                current ? { ...current, title: event.target.value } : current,
              );
            }}
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setRenaming(null);
              }}
            >
              {t('ask.cancel')}
            </Button>
            <Button variant="primary" type="submit">
              {t('proposal.save')}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t('conversations.delete_title')}
        description={t('conversations.delete_hint')}
        showTitle
      >
        <div className="mt-4 flex justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setDeleting(null);
            }}
          >
            {t('ask.cancel')}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (deleting) void aiActions.remove(deleting);
              setDeleting(null);
            }}
          >
            {t('conversations.delete')}
          </Button>
        </div>
      </Dialog>
    </nav>
  );
}
