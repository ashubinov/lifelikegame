// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { currentLogicalDate } from '@/services/logicalDate';
import { setupAppEnv, renderApp, type AppEnv } from '@tests/utils/renderApp';
import { getRecurrenceService, getTaskService } from '../actions';
import { RecurrenceSection } from './RecurrenceSection';

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
});

afterEach(() => {
  env.dispose();
});

async function renderFor(taskId: string): Promise<void> {
  const task = await env.repos.tasks.get(taskId);
  if (!task) throw new Error('task missing');
  renderApp(<RecurrenceSection task={task} />, env);
}

describe('RecurrenceSection', () => {
  it('makes a task repeat weekly and shows the rule in words', async () => {
    const user = userEvent.setup();
    const task = await getTaskService().createTask({
      title: 'Полить цветы',
      scheduledDate: currentLogicalDate(),
    });
    await renderFor(task.id);

    expect(await screen.findByText('Задача не повторяется')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Повторять…' }));
    expect(await screen.findByRole('dialog', { name: 'Повторение задачи' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByText(/Каждую неделю/)).toBeInTheDocument();
    const templates = await env.repos.tasks.listTemplates();
    expect(templates).toHaveLength(1);
    expect(templates[0]).toMatchObject({ title: 'Полить цветы' });
    expect((await env.repos.tasks.listInstances(templates[0]?.id ?? '')).length).toBeGreaterThan(3);
  });

  it('supports "after completion" series with an interval', async () => {
    const user = userEvent.setup();
    const task = await getTaskService().createTask({
      title: 'Фильтр',
      scheduledDate: currentLogicalDate(),
    });
    await renderFor(task.id);

    await user.click(await screen.findByRole('button', { name: 'Повторять…' }));
    await user.click(await screen.findByRole('radio', { name: 'День' }));
    const interval = screen.getByLabelText('Каждые');
    fireEvent.change(interval, { target: { value: '3' } });
    await user.click(screen.getByRole('radio', { name: 'После выполнения' }));
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByText(/после выполнения: каждые 3 дня/)).toBeInTheDocument();
    const [template] = await env.repos.tasks.listTemplates();
    expect(await env.repos.tasks.listInstances(template?.id ?? '')).toHaveLength(1);
  });

  it('can be stopped again', async () => {
    const user = userEvent.setup();
    const task = await getTaskService().createTask({
      title: 'Йога',
      scheduledDate: currentLogicalDate(),
    });
    await getRecurrenceService().makeRecurring(task.id, { freq: 'daily' });
    await renderFor(task.id);

    expect(await screen.findByText('Каждый день')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Остановить повторение' }));
    expect(await screen.findByText('Задача не повторяется')).toBeInTheDocument();
    expect(await env.repos.tasks.listTemplates()).toEqual([]);
  });

  it('"apply to all future" copies this task’s fields to the coming instances', async () => {
    const user = userEvent.setup();
    const task = await getTaskService().createTask({
      title: 'Йога',
      scheduledDate: currentLogicalDate(),
    });
    const { template } = await getRecurrenceService().makeRecurring(task.id, { freq: 'daily' });
    await getTaskService().updateTask(task.id, { title: 'Йога утром', difficulty: 'hard' });
    await renderFor(task.id);

    await user.click(await screen.findByRole('button', { name: 'Применить ко всем будущим' }));
    await waitFor(async () => {
      const later = (await env.repos.tasks.listInstances(template.id)).filter(
        (t) => t.id !== task.id,
      );
      expect(later.length).toBeGreaterThan(0);
      expect(later.every((t) => t.title === 'Йога утром' && t.difficulty === 'hard')).toBe(true);
    });
  });
});
