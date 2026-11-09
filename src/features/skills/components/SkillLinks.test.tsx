// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderApp } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { getGoalService } from '../../goals/actions';
import { useSettingsStore } from '../../settings/store';
import { QuickAddBar } from '../../tasks/components/QuickAddBar';
import { getTaskService } from '../../tasks/actions';
import { getSkillService } from '../actions';
import { GoalSkillsTab } from './GoalSkillsTab';
import { TaskSkillsEditor } from './TaskSkillsEditor';

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
});

afterEach(() => {
  env.dispose();
});

async function seed() {
  const skills = getSkillService();
  const tree = await skills.createTree({ name: 'Rust' });
  const syntax = await skills.createSkill(tree.id, { name: 'Синтаксис' });
  const ownership = await skills.createSkill(tree.id, { name: 'Владение' });
  await skills.addEdge(syntax.id, ownership.id, 2);
  return { tree, syntax, ownership };
}

describe('TaskSkillsEditor', () => {
  it('links and unlinks skills; weights appear once there are several', async () => {
    const user = userEvent.setup();
    const { syntax, ownership } = await seed();
    const task = await getTaskService().createTask({ title: 'Учить Rust' });
    renderApp(<TaskSkillsEditor taskId={task.id} />, env);

    expect(
      await screen.findByText(/Опыт за эту задачу не идёт ни в один навык/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Добавить навык' }));
    await user.click(await screen.findByRole('option', { name: /Синтаксис/ }));
    expect(await screen.findByText('Синтаксис')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Вес навыка/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Добавить навык' }));
    await user.click(await screen.findByRole('option', { name: /Владение/ }));
    const weight = await screen.findByLabelText('Вес навыка «Владение»');
    await user.clear(weight);
    await user.type(weight, '3');
    await user.tab();
    await waitFor(async () => {
      expect((await env.repos.skills.taskSkills([task.id])).get(task.id)).toEqual([
        { skillId: syntax.id, weight: 1 },
        { skillId: ownership.id, weight: 3 },
      ]);
    });

    await user.click(screen.getByRole('button', { name: 'Отвязать навык «Синтаксис»' }));
    await waitFor(async () => {
      expect((await env.repos.skills.taskSkills([task.id])).get(task.id)).toEqual([
        { skillId: ownership.id, weight: 3 },
      ]);
    });
  });

  it('says a subtask without skills uses its parent’s', async () => {
    const parent = await getTaskService().createTask({ title: 'Родитель' });
    const sub = await getTaskService().createTask({ title: 'Дочерняя', parentTaskId: parent.id });
    renderApp(<TaskSkillsEditor taskId={sub.id} inherited />, env);
    expect(await screen.findByText(/опыт пойдёт в навыки родительской задачи/)).toBeInTheDocument();
  });

  it('lists locked skills but refuses them under strict locks', async () => {
    const user = userEvent.setup();
    await seed();
    useSettingsStore.getState().patch({ 'skills.strict_locks': true });
    const task = await getTaskService().createTask({ title: 'Учить Rust' });
    renderApp(<TaskSkillsEditor taskId={task.id} />, env);
    await user.click(await screen.findByRole('button', { name: 'Добавить навык' }));
    const locked = await screen.findByRole('option', { name: /Владение/ });
    expect(locked).toBeDisabled();
    expect(await screen.findByRole('option', { name: /Синтаксис/ })).toBeEnabled();
  });
});

describe('quick add with ^skill', () => {
  const input = () => screen.getByRole('combobox', { name: 'Новая задача' });

  it('links a task to the named skill and shows it as a chip', async () => {
    const user = userEvent.setup();
    const { syntax } = await seed();
    renderApp(<QuickAddBar dateRule="setting" />, env);

    await user.type(input(), 'Разобрать главу ^Синтаксис');
    const chips = within(screen.getByRole('list', { name: 'Распознано в тексте' }));
    expect(chips.getByText('^Синтаксис')).toBeInTheDocument();

    await user.keyboard('{Enter}');
    await waitFor(async () => {
      expect(await env.repos.tasks.listOpenTopLevel()).toHaveLength(1);
    });
    const [task] = await env.repos.tasks.listOpenTopLevel();
    expect(task?.title).toBe('Разобрать главу');
    expect((await env.repos.skills.taskSkills([task?.id ?? ''])).get(task?.id ?? '')).toEqual([
      { skillId: syntax.id, weight: 1 },
    ]);
  });

  it('keeps an unknown ^word in the title', async () => {
    const user = userEvent.setup();
    await seed();
    renderApp(<QuickAddBar dateRule="setting" />, env);
    await user.type(input(), 'Купить ^степень{Enter}');
    await waitFor(async () => {
      expect(await env.repos.tasks.listOpenTopLevel()).toHaveLength(1);
    });
    const [task] = await env.repos.tasks.listOpenTopLevel();
    expect(task?.title).toBe('Купить ^степень');
  });

  it('offers skills when ^ is typed and completes the word', async () => {
    const user = userEvent.setup();
    await seed();
    renderApp(<QuickAddBar dateRule="setting" />, env);
    await user.type(input(), 'Читать ^Вла');
    const list = await screen.findByRole('listbox', { name: 'Навыки' });
    await user.click(within(list).getByRole('option', { name: 'Владение' }));
    expect(input()).toHaveValue('Читать ^Владение ');
  });
});

describe('GoalSkillsTab', () => {
  it('links skills to a goal, shows their level and unlinks them', async () => {
    const user = userEvent.setup();
    const { syntax } = await seed();
    const goal = await getGoalService().createGoal({ title: 'Выучить Rust' });
    await renderInRouter(env, <GoalSkillsTab goalId={goal.id} />);

    expect(await screen.findByText('Навыки не привязаны')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Привязать навык' }));
    await user.click(await screen.findByRole('option', { name: /Синтаксис/ }));
    expect(await screen.findByText('Ур. 0/10')).toBeInTheDocument();
    expect(await env.repos.skills.goalSkillIds(goal.id)).toEqual([syntax.id]);

    await user.click(screen.getByRole('button', { name: 'Отвязать навык «Синтаксис»' }));
    await waitFor(async () => {
      expect(await env.repos.skills.goalSkillIds(goal.id)).toEqual([]);
    });
  });
});
