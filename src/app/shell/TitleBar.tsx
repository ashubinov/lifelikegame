import { useRouterState } from '@tanstack/react-router';
import { Copy, Minus, PanelRight, Search, Square, X } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { windowService } from '@/services/window';
import { IconButton } from '@/ui/IconButton';
import { Kbd } from '@/ui/Kbd';
import { ICON_STROKE, navIdForPath } from './navItems';
import { FocusTimerPill } from '@/features/focus/components/FocusTimerPill';
import { useShellStore } from './shellStore';

/** The app mark: two ascending chevrons, same motif as the app icon. */
function AppMark(): ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.5 9.5 8 5l4.5 4.5"
        stroke="var(--accent)"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3.5 13 8 8.5 12.5 13"
        stroke="var(--accent)"
        strokeOpacity="0.45"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function WindowButton({
  label,
  onClick,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: ReactElement;
}): ReactElement {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'inline-flex h-full w-[46px] items-center justify-center text-text-muted transition-colors duration-(--motion-fast)',
        danger ? 'hover:bg-danger hover:text-text-on-accent' : 'hover:bg-bg-hover hover:text-text',
      )}
    >
      {children}
    </button>
  );
}

export function TitleBar(): ReactElement {
  const { t } = useTranslation(['shell', 'nav', 'common']);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const navId = navIdForPath(pathname);
  const rightPanelOpen = useShellStore((state) => state.rightPanelOpen);
  const toggleRightPanel = useShellStore((state) => state.toggleRightPanel);
  const setPaletteOpen = useShellStore((state) => state.setPaletteOpen);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let alive = true;
    const refresh = (): void => {
      void windowService.isMaximized().then((value) => {
        if (alive) setMaximized(value);
      });
    };
    refresh();
    const stop = windowService.onResized(refresh);
    return () => {
      alive = false;
      stop();
    };
  }, []);

  return (
    // Double-clicking the drag region maximises/restores the window (handled by Tauri).
    <header
      data-tauri-drag-region
      className="glass-surface flex h-8 shrink-0 items-center border-b border-border bg-bg-sunken select-none"
    >
      <div
        data-tauri-drag-region
        className="pointer-events-none flex min-w-0 flex-1 items-center gap-2 pl-3"
      >
        <AppMark />
        <span className="truncate text-[12px] text-text-muted">{t('common:app_name')}</span>
        {navId ? (
          <>
            <span className="text-text-faint">/</span>
            <span className="truncate text-[12px] text-text">{t(`nav:${navId}`)}</span>
          </>
        ) : null}
      </div>

      <div className="flex items-center gap-1 pr-1">
        <FocusTimerPill />
        <button
          type="button"
          onClick={() => {
            setPaletteOpen(true);
          }}
          className="mr-1 flex h-6 items-center gap-2 rounded-md border border-border bg-bg px-2 text-[12px] text-text-muted transition-colors duration-(--motion-fast) hover:bg-bg-hover hover:text-text"
        >
          <Search size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
          <span>{t('shell:titlebar.search')}</span>
          <span className="flex gap-0.5">
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>
        <IconButton
          label={t('shell:titlebar.toggle_ai_panel')}
          shortcut="Ctrl J"
          variant={rightPanelOpen ? 'active' : 'ghost'}
          aria-pressed={rightPanelOpen}
          onClick={toggleRightPanel}
          icon={<PanelRight size={15} strokeWidth={ICON_STROKE} />}
        />
      </div>

      {windowService.isAvailable() ? (
        <div className="flex h-full items-stretch">
          <WindowButton
            label={t('shell:window.minimize')}
            onClick={() => void windowService.minimize()}
          >
            <Minus size={14} strokeWidth={ICON_STROKE} />
          </WindowButton>
          <WindowButton
            label={maximized ? t('shell:window.restore') : t('shell:window.maximize')}
            onClick={() => void windowService.toggleMaximize()}
          >
            {maximized ? (
              <Copy size={12} strokeWidth={ICON_STROKE} />
            ) : (
              <Square size={12} strokeWidth={ICON_STROKE} />
            )}
          </WindowButton>
          <WindowButton
            label={t('shell:window.close')}
            onClick={() => void windowService.close()}
            danger
          >
            <X size={15} strokeWidth={ICON_STROKE} />
          </WindowButton>
        </div>
      ) : null}
    </header>
  );
}
