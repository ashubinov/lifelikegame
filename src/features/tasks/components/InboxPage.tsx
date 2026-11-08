import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/ui/EmptyState';
import { useInbox } from '../hooks';
import { useToday } from '../useToday';
import { QuickAddBar } from './QuickAddBar';
import { TaskList } from './TaskList';
import { TasksTabs } from './TasksTabs';

/** Open tasks with no date and no goal: a place to drop thoughts and sort them out later. */
export function InboxPage(): ReactElement {
  const { t } = useTranslation('tasks');
  const today = useToday();
  const inbox = useInbox();

  return (
    <div>
      <TasksTabs />
      <h1 className="mb-5 text-[24px] text-text">{t('inbox.title')}</h1>
      <QuickAddBar dateRule="none" />
      {inbox?.length === 0 ? (
        <EmptyState title={t('inbox.empty_title')} hint={t('inbox.empty_hint')} />
      ) : null}
      {inbox && inbox.length > 0 ? (
        <TaskList
          aria-label={t('inbox.title')}
          tasks={inbox}
          today={today}
          showDate={false}
          sortable={false}
        />
      ) : null}
    </div>
  );
}
