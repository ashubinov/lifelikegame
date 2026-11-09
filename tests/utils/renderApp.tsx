import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { createRepositories, setRepositories, type Repositories } from '@/db/instance';
import { DEFAULT_GOAL_FILTER } from '@/domain/goals/filter';
import { defaultSettings } from '@/domain/settings/schema';
import { resetAchievementServices } from '@/features/achievements/actions';
import { resetGoalServices } from '@/features/goals/actions';
import { resetProfileService } from '@/features/profile/actions';
import { useCompletionStore } from '@/features/goals/completionStore';
import { useGoalsUi } from '@/features/goals/store';
import { resetHabitService } from '@/features/habits/actions';
import { useHabitsUi } from '@/features/habits/store';
import { resetSkillService } from '@/features/skills/actions';
import { useSkillsUi } from '@/features/skills/store';
import { useCalendarUi } from '@/features/calendar/store';
import { resetTaskService } from '@/features/tasks/actions';
import { useTasksUi } from '@/features/tasks/store';
import { useSettingsStore } from '@/features/settings/store';
import { getI18n, initI18n } from '@/i18n';
import { bus } from '@/services/bus';
import { installQueryInvalidation } from '@/services/queryInvalidation';
import { undoStack } from '@/services/undoStack';
import { TooltipProvider } from '@/ui/Tooltip';
import { useToastStore } from '@/ui/toast/toastStore';
import { FakeClock } from './FakeClock';
import { createTestDb, type TestDb } from './sqlite';

export interface AppEnv {
  t: TestDb;
  repos: Repositories;
  queryClient: QueryClient;
  /** Stops the bus subscription and drops the database. */
  dispose: () => void;
}

/**
 * Wires the real app stack — repositories on an in-memory SQLite, the task service, the bus,
 * query invalidation — for component tests in jsdom. Time is the real system time (the
 * components read it themselves), so tests should not depend on a particular date.
 */
export async function setupAppEnv(): Promise<AppEnv> {
  await initI18n('ru');
  const t = createTestDb();
  const repos = createRepositories(t.db, new FakeClock(new Date()));
  setRepositories(repos);
  resetTaskService();
  resetGoalServices();
  resetAchievementServices();
  resetProfileService();
  resetHabitService();
  useSettingsStore.getState().hydrate(defaultSettings());
  useHabitsUi.setState({ form: null, showArchived: false, logDialog: null });
  resetSkillService();
  useSkillsUi.setState({
    selectedSkillId: null,
    editMode: false,
    treeForm: null,
    skillForm: null,
    newTreeOpen: false,
    prerequisiteDialogSkillId: null,
    taskDialogSkillId: null,
    pulses: new Map(),
  });
  useCalendarUi.setState({ anchor: null, quickAdd: null });
  useGoalsUi.setState({ filter: DEFAULT_GOAL_FILTER, form: null, areasOpen: false });
  useCompletionStore.setState({ queue: [] });
  useTasksUi.setState({
    selectedId: null,
    detailId: null,
    editing: null,
    collapsed: new Set(),
    pendingDelete: null,
  });
  useToastStore.getState().clear();
  undoStack.clear();

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0, gcTime: 0 } },
  });
  const stop = installQueryInvalidation(queryClient, bus);
  return {
    t,
    repos,
    queryClient,
    dispose: () => {
      stop();
      queryClient.clear();
      setRepositories(undefined);
      resetTaskService();
      resetGoalServices();
      resetHabitService();
      resetSkillService();
    },
  };
}

export function renderApp(ui: ReactElement, env: AppEnv): RenderResult {
  return render(
    <QueryClientProvider client={env.queryClient}>
      <I18nextProvider i18n={getI18n()}>
        <TooltipProvider>{ui}</TooltipProvider>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}
