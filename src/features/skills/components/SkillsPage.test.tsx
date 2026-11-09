// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderSkillRoutes } from '@tests/utils/renderRoutes';
import { useSettingsStore } from '../../settings/store';
import { undoStack } from '@/services/undoStack';
import { getTaskService } from '../../tasks/actions';
import { getSkillService } from '../actions';

// React Flow measures real layout, which jsdom does not have; the page around it is what these
// tests are about (the canvas gets its own smoke test in SkillCanvas.test.tsx).
vi.mock('./SkillCanvas', () => ({ SkillCanvas: () => <div>skill-canvas</div> }));

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
  useSettingsStore.getState().patch({ 'skills.view': 'list' });
});

afterEach(() => {
  env.dispose();
});

/** A row of the nested list (the "Next:" chips repeat skill names as buttons elsewhere). */
async function listRow(name: RegExp): Promise<HTMLElement> {
  return within(await screen.findByRole('tree')).findByRole('button', { name });
}

async function seedTree() {
  const skills = getSkillService();
  const tree = await skills.createTree({ name: 'Rust' });
  const syntax = await skills.createSkill(tree.id, { name: 'Синтаксис' });
  const ownership = await skills.createSkill(tree.id, { name: 'Владение' });
  await skills.addEdge(syntax.id, ownership.id, 2);
  return { tree, syntax, ownership };
}

describe('SkillsPage', () => {
  it('invites to create the first tree', async () => {
    await renderSkillRoutes(env);
    expect(await screen.findByText('Деревьев навыков пока нет')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Новое дерево' }).length).toBeGreaterThan(0);
  });

  it('creates a tree from a template with its skills and prerequisites', async () => {
    const user = userEvent.setup();
    await renderSkillRoutes(env);
    await user.click((await screen.findAllByRole('button', { name: 'Новое дерево' }))[0]!);
    await user.click(await screen.findByRole('button', { name: /Из шаблона/ }));
    await user.click(await screen.findByRole('button', { name: /Язык программирования/ }));

    expect(
      await screen.findByRole('heading', { name: 'Язык программирования' }),
    ).toBeInTheDocument();
    const [tree] = await env.repos.skills.listTrees();
    expect(tree?.name).toBe('Язык программирования');
    expect(await env.repos.skills.listSkills(tree?.id)).toHaveLength(7);
    // The nested list shows the roots; the template's first skill is a root.
    expect(await listRow(/Синтаксис/)).toBeInTheDocument();
  });

  it('creates an empty tree from the dialog', async () => {
    const user = userEvent.setup();
    await renderSkillRoutes(env);
    await user.click((await screen.findAllByRole('button', { name: 'Новое дерево' }))[0]!);
    await user.click(await screen.findByRole('button', { name: /Пустое дерево/ }));
    await user.type(await screen.findByLabelText('Название'), 'Гитара');
    await user.click(screen.getByRole('button', { name: 'Создать' }));

    expect(await screen.findByRole('heading', { name: 'Гитара' })).toBeInTheDocument();
    expect((await env.repos.skills.listTrees()).map((tree) => tree.name)).toEqual(['Гитара']);
  });

  it('shows a locked skill with its banked XP and opens it in the detail panel', async () => {
    const user = userEvent.setup();
    const { ownership } = await seedTree();
    const task = await getTaskService().createTask({
      title: 'Читать про владение',
      difficulty: 'hard',
      skills: [{ skillId: ownership.id }],
    });
    await getTaskService().completeTask(task.id);

    await renderSkillRoutes(env);
    const row = await listRow(/Владение/);
    expect(row).toHaveTextContent('заблокирован · 40 XP в запасе');

    await user.click(row);
    const panel = await screen.findByRole('complementary', { name: 'Подробности навыка' });
    expect(within(panel).getByText(/Заблокирован: накоплено 40 XP/)).toBeInTheDocument();
    // The unmet prerequisite is listed with its level.
    expect(within(panel).getByRole('button', { name: 'Синтаксис' })).toBeInTheDocument();
    expect(within(panel).getByLabelText('Нужный уровень навыка «Синтаксис»')).toHaveValue(2);
  });

  it('shows the XP left to the next level, and the skill updates when a linked task is finished', async () => {
    const user = userEvent.setup();
    const { syntax } = await seedTree();
    const task = await getTaskService().createTask({
      title: 'Разобрать синтаксис',
      difficulty: 'medium',
      skills: [{ skillId: syntax.id }],
    });
    await renderSkillRoutes(env);
    await user.click(await listRow(/Синтаксис/));
    const panel = await screen.findByRole('complementary', { name: 'Подробности навыка' });
    expect(await within(panel).findByText('До 1 ур. осталось 50 XP')).toBeInTheDocument();
    expect(within(panel).getByText('Разобрать синтаксис')).toBeInTheDocument();

    await getTaskService().completeTask(task.id); // 20 XP
    expect(await within(panel).findByText('До 1 ур. осталось 30 XP')).toBeInTheDocument();
  });

  it('adds a prerequisite from the panel and refuses a loop', async () => {
    const user = userEvent.setup();
    const { syntax, ownership } = await seedTree();
    await renderSkillRoutes(env);
    await user.click(await listRow(/Синтаксис/));
    const panel = await screen.findByRole('complementary', { name: 'Подробности навыка' });
    await user.click(within(panel).getByRole('button', { name: 'Добавить' }));

    // "Владение" depends on "Синтаксис", so it cannot become its prerequisite.
    const dialog = await screen.findByRole('dialog', { name: 'Требование к навыку' });
    expect(within(dialog).getByText(/Нет подходящих навыков/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Добавить' })).toBeDisabled();
    await user.keyboard('{Escape}');

    await expect(getSkillService().addEdge(ownership.id, syntax.id)).rejects.toMatchObject({
      code: 'cycle',
    });
  });

  it('ticks a resource and pays the reward once', async () => {
    const user = userEvent.setup();
    const { syntax } = await seedTree();
    await getSkillService().updateSkill(syntax.id, {
      resources: [{ title: 'The Rust Book', kind: 'book', done: false }],
    });
    await renderSkillRoutes(env);
    await user.click(await listRow(/Синтаксис/));
    const panel = await screen.findByRole('complementary', { name: 'Подробности навыка' });

    await user.click(
      await within(panel).findByRole('checkbox', { name: /Отметить изученным: The Rust Book/ }),
    );
    await waitFor(async () => {
      expect((await env.repos.skills.xpTotals()).get(syntax.id)).toBe(10);
    });
    expect(await within(panel).findByText('До 1 ур. осталось 40 XP')).toBeInTheDocument();
  });

  it('creates a task for the selected skill', async () => {
    const user = userEvent.setup();
    const { syntax } = await seedTree();
    await renderSkillRoutes(env);
    await user.click(await listRow(/Синтаксис/));
    const panel = await screen.findByRole('complementary', { name: 'Подробности навыка' });
    await user.click(within(panel).getByRole('button', { name: 'Задача' }));

    const dialog = await screen.findByRole('dialog', { name: 'Задача для навыка' });
    await user.type(within(dialog).getByRole('textbox'), 'Написать парсер !3');
    await user.click(within(dialog).getByRole('button', { name: 'Создать' }));

    await waitFor(async () => {
      expect(await env.repos.tasks.listOpenTopLevel()).toHaveLength(1);
    });
    const [task] = await env.repos.tasks.listOpenTopLevel();
    expect(task).toMatchObject({ title: 'Написать парсер', difficulty: 'medium' });
    expect((await env.repos.skills.taskSkills([task?.id ?? '']))?.get(task?.id ?? '')).toEqual([
      { skillId: syntax.id, weight: 1 },
    ]);
  });

  it('switches between the map and the list', async () => {
    const user = userEvent.setup();
    await seedTree();
    useSettingsStore.getState().patch({ 'skills.view': 'canvas' });
    await renderSkillRoutes(env);
    expect(await screen.findByText('skill-canvas')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Список/ }));
    expect(await screen.findByRole('tree', { name: /Навыки дерева «Rust»/ })).toBeInTheDocument();
  });

  it('deletes a skill and brings it back with undo', async () => {
    const user = userEvent.setup();
    await seedTree();
    await renderSkillRoutes(env);
    await user.click(await listRow(/Синтаксис/));
    const panel = await screen.findByRole('complementary', { name: 'Подробности навыка' });
    await user.click(within(panel).getByRole('button', { name: 'Удалить навык' }));
    await waitFor(() => {
      expect(
        within(screen.getByRole('tree')).queryByRole('button', { name: /Синтаксис/ }),
      ).not.toBeInTheDocument();
    });
    await undoStack.undo();
    expect(await listRow(/Синтаксис/)).toBeInTheDocument();
  });
});
