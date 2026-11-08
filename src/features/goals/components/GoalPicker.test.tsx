// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TaskNode } from '@/domain/tasks/types';
import { currentLogicalDate } from '@/services/logicalDate';
import { renderApp, setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { TaskList } from '../../tasks/components/TaskList';
import { getTaskService } from '../../tasks/actions';
import { useTaskNode } from '../../tasks/hooks';
import { getGoalService } from '../actions';
import { GoalPicker } from './GoalPicker';

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
});

afterEach(() => {
  env.dispose();
});

/** The picker reading its task through the same hook the detail sheet uses. */
function Harness({ taskId }: { taskId: string }) {
  const node = useTaskNode(taskId);
  return node ? <GoalPicker task={node} /> : null;
}

describe('GoalPicker (task detail sheet)', () => {
  it('links a task to a goal, then to one of its milestones, and unlinks again', async () => {
    const user = userEvent.setup();
    const goal = await getGoalService().createGoal({ title: 'Выучить Rust' });
    const milestone = await getGoalService().createMilestone(goal.id, { title: 'Основы' });
    await getGoalService().createGoal({ title: 'Отказ', progressMode: 'manual' });
    const task = await getTaskService().createTask({ title: 'Прочитать главу' });
    await renderInRouter(env, <Harness taskId={task.id} />);

    const goalSelect = await screen.findByRole('combobox', { name: 'Цель' });
    const milestoneSelect = screen.getByRole('combobox', { name: 'Этап' });
    expect(milestoneSelect).toBeDisabled();

    // The goals arrive with the shared snapshot query: wait for them to be listed.
    await screen.findByRole('option', { name: 'Выучить Rust' });
    await user.selectOptions(goalSelect, goal.id);
    await waitFor(async () => {
      expect((await env.repos.tasks.get(task.id))?.goalId).toBe(goal.id);
    });
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Этап' })).toBeEnabled();
    });

    await screen.findByRole('option', { name: 'Основы' });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Этап' }), milestone.id);
    await waitFor(async () => {
      expect(await env.repos.tasks.get(task.id)).toMatchObject({
        goalId: goal.id,
        milestoneId: milestone.id,
      });
    });
    expect(screen.getByRole('link', { name: 'Открыть цель' })).toBeInTheDocument();

    // Clearing the goal clears the milestone with it.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Цель' }), '');
    await waitFor(async () => {
      expect(await env.repos.tasks.get(task.id)).toMatchObject({ goalId: null, milestoneId: null });
    });
  });

  it('lists goals in hierarchy order with sub-goals indented, and hides finished goals', async () => {
    const parent = await getGoalService().createGoal({ title: 'Родитель' });
    await getGoalService().createGoal({ title: 'Подцель', parentGoalId: parent.id });
    const finished = await getGoalService().createGoal({ title: 'Готовая' });
    await getGoalService().completeGoal(finished.id);
    const task = await getTaskService().createTask({ title: 'Задача' });
    await renderInRouter(env, <Harness taskId={task.id} />);

    const select = await screen.findByRole('combobox', { name: 'Цель' });
    await waitFor(() => {
      expect([...select.querySelectorAll('option')].map((option) => option.textContent)).toEqual([
        'Без цели',
        'Родитель',
        '– Подцель',
      ]);
    });
  });

  it('keeps the current goal selectable even after it was completed', async () => {
    const goal = await getGoalService().createGoal({ title: 'Старая' });
    const task = await getTaskService().createTask({ title: 'Задача', goalId: goal.id });
    await getGoalService().completeGoal(goal.id);
    await renderInRouter(env, <Harness taskId={task.id} />);

    const select = await screen.findByRole('combobox', { name: 'Цель' });
    await waitFor(() => {
      expect(select).toHaveValue(goal.id);
    });
  });
});

describe('the goal chip on a task row', () => {
  it('shows the goal’s name on the task and nothing for an unlinked task', async () => {
    const goal = await getGoalService().createGoal({ title: 'Rust', color: '#4fb8a5' });
    const linked = await getTaskService().createTask({
      title: 'Со связью',
      goalId: goal.id,
      scheduledDate: currentLogicalDate(),
    });
    const free = await getTaskService().createTask({
      title: 'Без связи',
      scheduledDate: currentLogicalDate(),
    });
    const nodes: TaskNode[] = [
      { ...linked, children: [] },
      { ...free, children: [] },
    ];
    renderApp(
      <TaskList
        aria-label="План"
        tasks={nodes}
        today={currentLogicalDate()}
        showDate={false}
        sortable={false}
      />,
      env,
    );

    const chip = await screen.findByTitle('Цель: Rust');
    expect(chip).toHaveTextContent('Rust');
    expect(screen.getAllByTitle(/^Цель: /)).toHaveLength(1);
  });
});
