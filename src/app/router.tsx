import { createRootRoute, createRoute, createRouter, type AnyRoute } from '@tanstack/react-router';
import { NAV_ITEM_IDS, type NavItemId } from '@/domain/nav';
import { SettingsPage } from '@/features/settings/components/SettingsPage';
import { ErrorFallback } from './ErrorFallback';
import { NAV_PATHS } from './shell/navItems';
import { ComingSoonPage } from './shell/ComingSoonPage';
import { Shell } from './shell/Shell';

const rootRoute = createRootRoute({ component: Shell });

function pageFor(id: NavItemId) {
  return id === 'settings' ? SettingsPage : () => <ComingSoonPage id={id} />;
}

/** One route per main screen. Only Settings is a real page in M0; the rest are placeholders. */
const routes: AnyRoute[] = NAV_ITEM_IDS.map((id) =>
  createRoute({ getParentRoute: () => rootRoute, path: NAV_PATHS[id], component: pageFor(id) }),
);

const routeTree = rootRoute.addChildren(routes);

export const router = createRouter({
  routeTree,
  // A crash inside one page is caught at that page's boundary and leaves the shell
  // (sidebar, title bar, palette) usable.
  defaultErrorComponent: ({ error, reset }) => <ErrorFallback error={error} reset={reset} />,
  defaultPreload: 'intent',
  // The app is a local single-window tool: keep the previous page until the next is ready.
  defaultPendingMs: 0,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
