import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { GoalDetailPage } from '@/features/goals/components/GoalDetailPage';
import { GoalsPage } from '@/features/goals/components/GoalsPage';
import { HabitDetailPage } from '@/features/habits/components/HabitDetailPage';
import { HabitsPage } from '@/features/habits/components/HabitsPage';
import { SkillsPage } from '@/features/skills/components/SkillsPage';
import { QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import { getI18n } from '@/i18n';
import { TooltipProvider } from '@/ui/Tooltip';
import type { AppEnv } from './renderApp';

/**
 * Renders the goal screens inside a real (in-memory) router, so links, params and navigation
 * behave as in the app. Only the routes these tests need are registered.
 */
export async function renderGoalRoutes(env: AppEnv, path: string): Promise<RenderResult> {
  // jsdom does not implement scrolling; the router restores scroll positions on navigation.
  window.scrollTo = () => undefined;
  const root = createRootRoute({ component: Outlet });
  const routes = [
    createRoute({ getParentRoute: () => root, path: '/goals', component: GoalsPage }),
    createRoute({ getParentRoute: () => root, path: '/goals/$goalId', component: GoalDetailPage }),
    createRoute({ getParentRoute: () => root, path: '/today', component: () => <p>today</p> }),
  ];
  const router = createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return render(
    <QueryClientProvider client={env.queryClient}>
      <I18nextProvider i18n={getI18n()}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

/** Renders any element inside a router (for components that contain links). */
export async function renderInRouter(env: AppEnv, element: ReactElement): Promise<RenderResult> {
  window.scrollTo = () => undefined;
  const router = createRouter({
    routeTree: createRootRoute({ component: () => element }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await router.load();
  return render(
    <QueryClientProvider client={env.queryClient}>
      <I18nextProvider i18n={getI18n()}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

/** Renders the habit screens inside an in-memory router (links and navigation work). */
export async function renderHabitRoutes(env: AppEnv, path: string): Promise<RenderResult> {
  window.scrollTo = () => undefined;
  const root = createRootRoute({ component: Outlet });
  const routes = [
    createRoute({ getParentRoute: () => root, path: '/habits', component: HabitsPage }),
    createRoute({
      getParentRoute: () => root,
      path: '/habits/$habitId',
      component: HabitDetailPage,
    }),
    createRoute({
      getParentRoute: () => root,
      path: '/goals/$goalId',
      component: () => <p>goal</p>,
    }),
  ];
  const router = createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return render(
    <QueryClientProvider client={env.queryClient}>
      <I18nextProvider i18n={getI18n()}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

/** Renders the skills page inside an in-memory router (goal and habit links resolve). */
export async function renderSkillRoutes(env: AppEnv, path = '/skills'): Promise<RenderResult> {
  window.scrollTo = () => undefined;
  const root = createRootRoute({ component: Outlet });
  const routes = [
    createRoute({ getParentRoute: () => root, path: '/skills', component: SkillsPage }),
    createRoute({
      getParentRoute: () => root,
      path: '/habits/$habitId',
      component: () => <p>habit</p>,
    }),
    createRoute({
      getParentRoute: () => root,
      path: '/goals/$goalId',
      component: () => <p>goal</p>,
    }),
  ];
  const router = createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return render(
    <QueryClientProvider client={env.queryClient}>
      <I18nextProvider i18n={getI18n()}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}
