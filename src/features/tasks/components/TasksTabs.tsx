import { Link } from '@tanstack/react-router';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

const TABS = [
  { to: '/today', key: 'today' },
  { to: '/today/upcoming', key: 'upcoming' },
  { to: '/today/inbox', key: 'inbox' },
  { to: '/today/all', key: 'all' },
] as const;

/** Switches between Today, Upcoming, Inbox and All tasks. */
export function TasksTabs(): ReactElement {
  const { t } = useTranslation('tasks');
  return (
    <nav aria-label={t('tabs.label')} className="mb-5 flex gap-1 border-b border-border">
      {TABS.map(({ to, key }) => (
        <Link
          key={key}
          to={to}
          activeOptions={{ exact: true }}
          className={cn(
            '-mb-px border-b-2 border-transparent px-3 pt-1 pb-2 text-[13px] text-text-muted',
            'transition-colors duration-(--motion-fast) ease-app hover:text-text',
            'data-[status=active]:border-accent data-[status=active]:text-text',
          )}
        >
          {t(`tabs.${key}`)}
        </Link>
      ))}
    </nav>
  );
}
