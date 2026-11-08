import { createRootRoute, createRoute, createRouter, type AnyRoute } from '@tanstack/react-router';
import { NAV_ITEM_IDS, type NavItemId } from '@/domain/nav';
import { GoalDetailPage } from '@/features/goals/components/GoalDetailPage';
import { GoalsPage } from '@/features/goals/components/GoalsPage';
import { SettingsPage } from '@/features/settings/components/SettingsPage';
import { AllTasksPage } from '@/features/tasks/components/AllTasksPage';
import { InboxPage } from '@/features/tasks/components/InboxPage';
import { TodayPage } from '@/features/tasks/components/TodayPage';
import { UpcomingPage } from '@/features/tasks/components/UpcomingPage';
import { ErrorFallback } from './ErrorFallback';
import { NAV_PATHS } from './shell/navItems';
import { ComingSoonPage } from './shell/ComingSoonPage';
import { Shell } from './shell/Shell';

const rootRoute = createRootRoute({ component: Shell });

function pageFor(id: NavItemId) {
  if (id === 'settings') return SettingsPage;
  if (id === 'today') return TodayPage;
  if (id === 'goals') return GoalsPage;
  return () => <ComingSoonPage id={id} />;
}

/** One route per main screen. Settings, Today and Goals are real pages; the rest are placeholders. */
const routes: AnyRoute[] = NAV_ITEM_IDS.map((id) =>
  createRoute({ getParentRoute: () => rootRoute, path: NAV_PATHS[id], component: pageFor(id) }),
);

/** The other task lists live under Today and share its sidebar item. */
const taskListRoutes: AnyRoute[] = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/today/upcoming',
    component: UpcomingPage,
  }),
  createRoute({ getParentRoute: () => rootRoute, path: '/today/inbox', component: InboxPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/today/all', component: AllTasksPage }),
];

/** A goal's own page; it shares the "Цели" sidebar item. */
const goalRoutes: AnyRoute[] = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/goals/$goalId',
    component: GoalDetailPage,
  }),
];

const routeTree = rootRoute.addChildren([...routes, ...taskListRoutes, ...goalRoutes]);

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
