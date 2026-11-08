// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { undoStack } from '@/services/undoStack';
import { useToastStore } from '@/ui/toast/toastStore';
import { renderApp, setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { useSettingsStore } from '../settings/store';
import { getTaskService } from '../tasks/actions';
import { getGoalService } from './actions';
import { useCompletionStore } from './completionStore';
import { GoalEffects } from './GoalEffects';

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
  useCompletionStore.setState({ queue: [] });
  renderApp(<GoalEffects />, env);
});

afterEach(() => {
  env.dispose();
});

const toasts = () => useToastStore.getState().toasts;

describe('GoalEffects', () => {
  it('opens the completion overlay with the summary when a goal is completed', async () => {
    const goal = await getGoalService().createGoal({ title: 'Большая цель', size: 'large' });
    await getGoalService().completeGoal(goal.id);

    await waitFor(() => {
      expect(useCompletionStore.getState().queue).toHaveLength(1);
    });
    expect(useCompletionStore.getState().queue[0]).toMatchObject({
      goalId: goal.id,
      title: 'Большая цель',
      xp: 500,
      tasksDone: 0,
      daysTaken: 1,
    });
  });

  it('shows only a toast when celebrations are off', async () => {
    useSettingsStore.getState().patch({ 'appearance.celebration': 'off' });
    const goal = await getGoalService().createGoal({ title: 'Тихая цель' });
    await getGoalService().completeGoal(goal.id);

    await waitFor(() => {
      expect(toasts().some((t) => t.title === 'Цель «Тихая цель» выполнена · +250 XP')).toBe(true);
    });
    expect(useCompletionStore.getState().queue).toEqual([]);
  });

  it('suggests completing a goal when its last task brings it to 100%, and can complete it', async () => {
    const goal = await getGoalService().createGoal({ title: 'Почти готово' });
    const task = await getTaskService().createTask({ title: 'Последняя задача', goalId: goal.id });
    await getTaskService().completeTask(task.id);

    await waitFor(() => {
      expect(toasts().some((t) => t.title === 'Цель «Почти готово» достигла 100 %')).toBe(true);
    });
    const suggestion = toasts().find((t) => t.title === 'Цель «Почти готово» достигла 100 %');
    expect(suggestion?.action?.label).toBe('Завершить');

    act(() => {
      suggestion?.action?.onClick();
    });
    await waitFor(async () => {
      expect((await env.repos.goals.get(goal.id))?.status).toBe('completed');
    });
  });

  it('suggests completion when the last milestone is finished (milestones mode)', async () => {
    const goal = await getGoalService().createGoal({
      title: 'По этапам',
      progressMode: 'milestones',
    });
    const milestone = await getGoalService().createMilestone(goal.id, { title: 'Единственный' });
    await getGoalService().completeMilestone(milestone.id);

    await waitFor(() => {
      expect(toasts().some((t) => t.title === 'Цель «По этапам» достигла 100 %')).toBe(true);
    });
  });

  it('stays quiet while the goal is below 100%, for subtasks, and when the hint is turned off', async () => {
    const goal = await getGoalService().createGoal({ title: 'Идёт' });
    const first = await getTaskService().createTask({ title: 'Первая', goalId: goal.id });
    await getTaskService().createTask({ title: 'Вторая', goalId: goal.id });
    await getTaskService().completeTask(first.id);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(toasts().filter((t) => t.title.includes('достигла 100'))).toEqual([]);

    useSettingsStore.getState().patch({ 'goals.suggest_completion': false });
    const done = await getGoalService().createGoal({ title: 'Без подсказки' });
    const only = await getTaskService().createTask({ title: 'Одна', goalId: done.id });
    await getTaskService().completeTask(only.id);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(toasts().filter((t) => t.title.includes('достигла 100'))).toEqual([]);
  });

  it('offers "Undo" right after a goal is deleted, and the button really restores it', async () => {
    const goal = await getGoalService().createGoal({ title: 'Случайно удалю' });
    await getGoalService().deleteGoal(goal.id);

    await waitFor(() => {
      expect(toasts().some((t) => t.title === 'Цель «Случайно удалю» удалена')).toBe(true);
    });
    const toast = toasts().find((t) => t.title === 'Цель «Случайно удалю» удалена');
    expect(toast?.action?.label).toBe('Отменить');

    act(() => {
      toast?.action?.onClick();
    });
    await waitFor(async () => {
      expect((await env.repos.goals.get(goal.id))?.deletedAt).toBeNull();
    });
  });

  it('drops the delete toast as soon as the undo history moves on', async () => {
    const goal = await getGoalService().createGoal({ title: 'Удалённая' });
    await getGoalService().deleteGoal(goal.id);
    await waitFor(() => {
      expect(toasts().some((t) => t.title === 'Цель «Удалённая» удалена')).toBe(true);
    });

    await getGoalService().createGoal({ title: 'Другое действие' });
    await waitFor(() => {
      expect(toasts().some((t) => t.title === 'Цель «Удалённая» удалена')).toBe(false);
    });
    expect(undoStack.canUndo).toBe(true);
  });
});
