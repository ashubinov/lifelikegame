import { useNavigate } from '@tanstack/react-router';
import { Command } from 'cmdk';
import { PanelLeft, PanelRight, Palette } from 'lucide-react';
import { useMemo, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { resolveSidebarItems } from '@/domain/nav';
import { BUILTIN_THEMES } from '@/domain/theme/builtin';
import { setSetting } from '@/features/settings/actions';
import { useSetting } from '@/features/settings/hooks';
import { chooseTheme } from '@/features/settings/themeActions';
import { logger } from '@/services/logger';
import { Kbd } from '@/ui/Kbd';
import { ICON_STROKE, NAV_ICONS, NAV_PATHS } from './navItems';
import { useShellStore } from './shellStore';

const itemClass =
  'flex h-9 cursor-default items-center gap-3 rounded-md px-3 text-[13px] text-text-muted select-none ' +
  'data-[selected=true]:bg-bg-active data-[selected=true]:text-text';
const groupClass =
  '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] ' +
  '[&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider ' +
  '[&_[cmdk-group-heading]]:text-text-faint';

function report(action: string): (error: unknown) => void {
  return (error) => {
    logger.error(`command "${action}" failed`, error);
  };
}

/**
 * The global command palette (Ctrl+K), skeleton edition: navigation, theme switching and a
 * few interface toggles. Later milestones register more commands (create task, open note,
 * start focus, ask the AI).
 */
export function CommandPalette(): ReactElement {
  const { t } = useTranslation(['shell', 'nav', 'settings']);
  const navigate = useNavigate();
  const open = useShellStore((state) => state.paletteOpen);
  const setOpen = useShellStore((state) => state.setPaletteOpen);
  const toggleRightPanel = useShellStore((state) => state.toggleRightPanel);
  const savedItems = useSetting('layout.sidebar_items');
  const sidebarCollapsed = useSetting('layout.sidebar_collapsed');

  // Every screen is reachable from the palette, even if hidden in the sidebar.
  const screens = useMemo(() => resolveSidebarItems(savedItems), [savedItems]);

  const run = (action: () => unknown, name: string): void => {
    setOpen(false);
    Promise.resolve().then(action).catch(report(name));
  };

  const item = (
    key: string,
    label: string,
    icon: ReactNode,
    onSelect: () => void,
    keywords: string[] = [],
  ): ReactElement => (
    <Command.Item
      key={key}
      value={`${key} ${label}`}
      keywords={keywords}
      onSelect={onSelect}
      className={itemClass}
    >
      <span className="shrink-0 text-text-faint">{icon}</span>
      <span className="truncate">{label}</span>
    </Command.Item>
  );

  return (
    <Command.Dialog
      open={open}
      onOpenChange={setOpen}
      label={t('shell:titlebar.search')}
      overlayClassName="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]"
      contentClassName="page-enter fixed top-[16%] left-1/2 z-50 w-[560px] max-w-[92vw] -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-bg-overlay shadow-lg"
    >
      <Command.Input
        placeholder={t('shell:palette.placeholder')}
        className="h-12 w-full border-b border-border bg-transparent px-4 text-[14px] text-text outline-none placeholder:text-text-faint"
      />
      <Command.List className="max-h-[360px] overflow-y-auto p-2">
        <Command.Empty className="px-3 py-8 text-center text-[13px] text-text-muted">
          {t('shell:palette.empty')}
        </Command.Empty>

        <Command.Group heading={t('shell:palette.group_navigate')} className={groupClass}>
          {screens.map(({ id }) => {
            const Icon = NAV_ICONS[id];
            return item(
              `nav-${id}`,
              t(`nav:${id}`),
              <Icon size={16} strokeWidth={ICON_STROKE} />,
              () => {
                setOpen(false);
                navigate({ to: NAV_PATHS[id] }).catch(report(`navigate ${id}`));
              },
              [id],
            );
          })}
        </Command.Group>

        <Command.Group heading={t('shell:palette.group_theme')} className={groupClass}>
          {BUILTIN_THEMES.map((theme) =>
            item(
              `theme-${theme.id}`,
              `${t('settings:appearance.theme.label')}: ${t(`settings:themes.${theme.id as 'graphite'}`)}`,
              <Palette size={16} strokeWidth={ICON_STROKE} />,
              () => {
                run(() => chooseTheme(theme.id), `theme ${theme.id}`);
              },
              [theme.id, theme.mode],
            ),
          )}
        </Command.Group>

        <Command.Group heading={t('shell:palette.group_interface')} className={groupClass}>
          {item(
            'toggle-right-panel',
            t('shell:palette.toggle_right_panel'),
            <PanelRight size={16} strokeWidth={ICON_STROKE} />,
            () => {
              setOpen(false);
              toggleRightPanel();
            },
          )}
          {item(
            'toggle-sidebar',
            t('shell:palette.toggle_sidebar'),
            <PanelLeft size={16} strokeWidth={ICON_STROKE} />,
            () => {
              run(
                () => setSetting('layout.sidebar_collapsed', !sidebarCollapsed),
                'toggle sidebar',
              );
            },
          )}
        </Command.Group>
      </Command.List>
      <div className="flex items-center justify-end gap-4 border-t border-border px-3 py-2 text-[11px] text-text-faint">
        <span className="flex items-center gap-1.5">
          <Kbd>↵</Kbd>
          {t('shell:palette.hint_navigate')}
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>Esc</Kbd>
          {t('shell:palette.hint_close')}
        </span>
      </div>
    </Command.Dialog>
  );
}
