import { Link } from '@tanstack/react-router';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { resolveSidebarItems } from '@/domain/nav';
import { useProfile } from '@/features/profile/hooks';
import { setSetting } from '@/features/settings/actions';
import { useSetting } from '@/features/settings/hooks';
import { cn } from '@/lib/cn';
import { logger } from '@/services/logger';
import { useViewportWidth } from '@/lib/useViewportWidth';
import { Avatar } from '@/ui/Avatar';
import { IconButton } from '@/ui/IconButton';
import { Tooltip } from '@/ui/Tooltip';
import { ICON_STROKE, NAV_ICONS, NAV_PATHS } from './navItems';

/** Below this window width the sidebar collapses to icons (design system §12). */
export const SIDEBAR_AUTO_COLLAPSE_WIDTH = 1100;

export function Sidebar(): ReactElement {
  const { t } = useTranslation(['nav', 'shell', 'common']);
  const savedItems = useSetting('layout.sidebar_items');
  const collapsedSetting = useSetting('layout.sidebar_collapsed');
  const viewportWidth = useViewportWidth();
  const profile = useProfile();

  const items = useMemo(
    () => resolveSidebarItems(savedItems).filter((item) => item.visible),
    [savedItems],
  );
  const collapsed = collapsedSetting || viewportWidth < SIDEBAR_AUTO_COLLAPSE_WIDTH;
  const name = profile?.displayName.trim() ? profile.displayName : t('common:player');

  const toggle = (): void => {
    setSetting('layout.sidebar_collapsed', !collapsedSetting).catch((error: unknown) => {
      logger.error('failed to save sidebar state', error);
    });
  };

  return (
    <aside
      style={{ width: collapsed ? 56 : 220 }}
      className="flex shrink-0 flex-col border-r border-border bg-bg transition-[width] duration-(--motion-base) ease-app select-none"
    >
      <nav
        aria-label={t('shell:sidebar.label')}
        className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2"
      >
        {items.map(({ id }) => {
          const Icon = NAV_ICONS[id];
          const label = t(`nav:${id}`);
          return (
            <Tooltip key={id} content={collapsed ? label : null} side="right">
              <Link
                to={NAV_PATHS[id]}
                activeOptions={{ exact: id === 'dashboard' }}
                aria-label={collapsed ? label : undefined}
                className={cn(
                  'flex h-8 items-center gap-3 rounded-md px-2.5 text-[13px] text-text-muted',
                  'transition-colors duration-(--motion-fast) ease-app hover:bg-bg-hover hover:text-text',
                  'data-[status=active]:bg-bg-active data-[status=active]:text-text',
                  collapsed && 'justify-center px-0',
                )}
              >
                <Icon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" className="shrink-0" />
                {collapsed ? null : <span className="truncate">{label}</span>}
              </Link>
            </Tooltip>
          );
        })}
      </nav>

      <div className="flex flex-col gap-2 border-t border-border p-2">
        <div className={cn('flex items-center gap-2.5 px-1', collapsed && 'justify-center px-0')}>
          <Avatar name={profile?.displayName ?? ''} size={32} />
          {collapsed ? null : (
            <span className="min-w-0 flex-1 truncate text-[13px] text-text">{name}</span>
          )}
        </div>
        <IconButton
          label={collapsed ? t('shell:sidebar.expand') : t('shell:sidebar.collapse')}
          onClick={toggle}
          disabled={viewportWidth < SIDEBAR_AUTO_COLLAPSE_WIDTH}
          className={cn(collapsed ? 'self-center' : 'self-end')}
          icon={
            collapsed ? (
              <PanelLeftOpen size={15} strokeWidth={ICON_STROKE} />
            ) : (
              <PanelLeftClose size={15} strokeWidth={ICON_STROKE} />
            )
          }
        />
      </div>
    </aside>
  );
}
