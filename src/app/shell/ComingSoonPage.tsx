import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { NavItemId } from '@/domain/nav';
import { EmptyState } from '@/ui/EmptyState';
import { ICON_STROKE, NAV_ICONS } from './navItems';

/**
 * Placeholder for screens that arrive in later milestones. One shared component behind
 * real routes, so navigation, the title bar and the palette already work end to end.
 */
export function ComingSoonPage({ id }: { id: NavItemId }): ReactElement {
  const { t } = useTranslation(['nav', 'shell']);
  const Icon = NAV_ICONS[id];
  return (
    <section aria-labelledby="page-title" className="flex h-full flex-col">
      <div className="flex items-center gap-3">
        <Icon size={20} strokeWidth={ICON_STROKE} className="text-text-muted" aria-hidden="true" />
        <h1 id="page-title" className="text-[24px] text-text">
          {t(`nav:${id}`)}
        </h1>
      </div>
      <EmptyState
        className="flex-1"
        title={t('shell:coming_soon.title')}
        hint={t('shell:coming_soon.hint')}
      />
    </section>
  );
}
