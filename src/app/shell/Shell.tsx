import { Outlet, useRouterState } from '@tanstack/react-router';
import { useEffect, type ReactElement } from 'react';
import { registerHotkey } from '@/services/hotkeys';
import { CommandPalette } from './CommandPalette';
import { RightPanel } from './RightPanel';
import { Sidebar } from './Sidebar';
import { TitleBar } from './TitleBar';
import { useShellStore } from './shellStore';

/** Global in-app shortcuts that belong to the shell itself. */
function useShellHotkeys(): void {
  useEffect(() => {
    const offs = [
      registerHotkey({
        id: 'palette.toggle',
        combo: 'mod+k',
        handler: () => {
          useShellStore.getState().togglePalette();
        },
      }),
      registerHotkey({
        id: 'right-panel.toggle',
        combo: 'mod+j',
        handler: () => {
          useShellStore.getState().toggleRightPanel();
        },
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);
}

/**
 * The app frame (docs/03-design-system.md §5): custom title bar on top, then
 * sidebar | main content | right panel, with the command palette floating above.
 */
export function Shell(): ReactElement {
  useShellHotkeys();
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  return (
    <div className="flex h-full flex-col bg-bg text-text">
      <TitleBar />
      <div className="relative flex min-h-0 flex-1">
        <Sidebar />
        <main className="min-w-0 flex-1 overflow-y-auto">
          {/* Re-keyed per route so every page gets the short fade-in. */}
          <div key={pathname} className="page-enter mx-auto h-full max-w-4xl px-8 py-8">
            <Outlet />
          </div>
        </main>
        <RightPanel />
      </div>
      <CommandPalette />
    </div>
  );
}
