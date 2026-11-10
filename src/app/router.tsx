import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  type AnyRoute,
} from '@tanstack/react-router';
import { NAV_ITEM_IDS, type NavItemId } from '@/domain/nav';
import { DashboardPage } from '@/features/dashboard/components/DashboardPage';
import { AchievementsPage } from '@/features/achievements/components/AchievementsPage';
import { AiPage } from '@/features/ai/components/AiPage';
import { ProfilePage } from '@/features/profile/components/ProfilePage';
import { GoalDetailPage } from '@/features/goals/components/GoalDetailPage';
import { GoalsPage } from '@/features/goals/components/GoalsPage';
import { HabitDetailPage } from '@/features/habits/components/HabitDetailPage';
import { HabitsPage } from '@/features/habits/components/HabitsPage';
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
  if (id === 'dashboard') return DashboardPage;
  if (id === 'today') return TodayPage;
  if (id === 'goals') return GoalsPage;
  if (id === 'habits') return HabitsPage;
  if (id === 'achievements') return AchievementsPage;
  if (id === 'profile') return ProfilePage;
  if (id === 'ai') return AiPage;
  // FullCalendar is heavy: it is fetched the first time the calendar is opened.
  if (id === 'calendar') {
    return lazyRouteComponent(
      () => import('@/features/calendar/components/CalendarPage'),
      'CalendarPage',
    );
  }
  // CodeMirror, react-markdown and sigma are heavy: the notes screens load on first use.
  if (id === 'notes') {
    return lazyRouteComponent(() => import('@/features/notes/components/NotesPage'), 'NotesPage');
  }
  if (id === 'graph') {
    return lazyRouteComponent(() => import('@/features/notes/components/GraphPage'), 'GraphPage');
  }
  // ECharts is heavy: the stats screen is fetched the first time it is opened.
  if (id === 'stats') {
    return lazyRouteComponent(() => import('@/features/stats/components/StatsPage'), 'StatsPage');
  }
  // React Flow and elkjs are heavy: they are fetched the first time the skills page is opened.
  if (id === 'skills') {
    return lazyRouteComponent(
      () => import('@/features/skills/components/SkillsPage'),
      'SkillsPage',
    );
  }
  return () => <ComingSoonPage id={id} />;
}

/** One route per main screen. Settings, Dashboard, Today, Goals, Habits, Calendar, Skills, Achievements, Notes, Graph, Stats, AI and Profile are real pages; the rest are placeholders. */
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

/** A habit's own page; it shares the "Привычки" sidebar item. */
const habitRoutes: AnyRoute[] = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/habits/$habitId',
    component: HabitDetailPage,
  }),
];

const routeTree = rootRoute.addChildren([
  ...routes,
  ...taskListRoutes,
  ...goalRoutes,
  ...habitRoutes,
]);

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
