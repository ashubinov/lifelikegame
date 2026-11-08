// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Task } from '@/domain/tasks/types';
import { currentLogicalDate } from '@/services/logicalDate';
import { undoStack } from '@/services/undoStack';
import { renderApp, setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { getTaskService } from '../actions';
import { useTodayView } from '../hooks';
import { useTasksUi } from '../store';
import { useToday } from '../useToday';
import { TaskList } from './TaskList';

let env: AppEnv;

/** The Today plan rendered through the same hooks the real page uses. */
function Harness(): ReactElement | null {
  const view = useTodayView();
  const today = useToday();
  if (!view) return null;
  return <TaskList aria-label="План" tasks={view.today} today={today} showDate={false} sortable />;
}

async function seed(...titles: string[]): Promise<Task[]> {
  const created: Task[] = [];
  for (const title of titles) {
    created.push(await getTaskService().createTask({ title, scheduledDate: currentLogicalDate() }));
  }
  return created;
}

const rows = () => screen.getAllByRole('listitem');
const rowFor = (title: string) => {
  const row = rows().find((element) => within(element).queryByText(title));
  if (!row) throw new Error(`no row for "${title}"`);
  return row;
};
const dbTask = async (id: string) => env.repos.tasks.get(id);

beforeEach(async () => {
  env = await setupAppEnv();
});

afterEach(() => {
  env.dispose();
});

describe('roving focus', () => {
  it('makes exactly one row reachable with Tab and moves focus with the arrow keys', async () => {
    const user = userEvent.setup();
    await seed('Первая', 'Вторая', 'Третья');
    renderApp(<Harness />, env);
    await screen.findByText('Первая');

    expect(rows().map((row) => row.tabIndex)).toEqual([0, -1, -1]);

    act(() => {
      rowFor('Первая').focus();
    });
    await user.keyboard('{ArrowDown}');
    expect(rowFor('Вторая')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(rowFor('Третья')).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(rowFor('Вторая')).toHaveFocus();
    // The row that has focus becomes the tab stop.
    expect(rowFor('Вторая').tabIndex).toBe(0);
  });

  it('does not run past the ends of the list', async () => {
    const user = userEvent.setup();
    await seed('Первая', 'Вторая');
    renderApp(<Harness />, env);
    await screen.findByText('Первая');
    act(() => {
      rowFor('Первая').focus();
    });
    await user.keyboard('{ArrowUp}');
    expect(rowFor('Первая')).toHaveFocus();
  });
});

describe('completing from the keyboard', () => {
  it('Space completes the focused task, awards XP, and keeps focus in the list', async () => {
    const user = userEvent.setup();
    const [first] = await seed('Первая', 'Вторая');
    renderApp(<Harness />, env);
    await screen.findByText('Первая');
    act(() => {
      rowFor('Первая').focus();
    });

    await user.keyboard(' ');

    await waitFor(async () => {
      expect((await dbTask(first?.id ?? ''))?.status).toBe('done');
    });
    expect(await env.repos.xp.totalProfileXp()).toBeGreaterThan(0);
    // The finished row leaves the list after a moment; focus must land on the next row, not on <body>.
    await waitFor(
      () => {
        expect(document.activeElement).not.toBe(document.body);
        expect(screen.queryByText('Первая')).not.toBeInTheDocument();
      },
      { timeout: 2000 },
    );
    expect(rowFor('Вторая')).toHaveFocus();
  });

  it('Space on a finished task reopens it', async () => {
    const user = userEvent.setup();
    const [task] = await seed('Готовая');
    await getTaskService().completeTask(task?.id ?? '');
    renderApp(
      <TaskList
        aria-label="x"
        tasks={[{ ...(await dbTask(task?.id ?? ''))!, children: [] }]}
        today={currentLogicalDate()}
        showDate={false}
        sortable={false}
      />,
      env,
    );
    act(() => {
      rowFor('Готовая').focus();
    });
    await user.keyboard(' ');
    await waitFor(async () => {
      expect((await dbTask(task?.id ?? ''))?.status).toBe('todo');
    });
    expect(await env.repos.xp.totalProfileXp()).toBe(0);
  });
});

describe('editing from the keyboard', () => {
  it('E opens the inline title editor; Enter saves the new title', async () => {
    const user = userEvent.setup();
    const [task] = await seed('Старое имя');
    renderApp(<Harness />, env);
    await screen.findByText('Старое имя');
    act(() => {
      rowFor('Старое имя').focus();
    });

    await user.keyboard('e');
    const editor = await screen.findByRole('textbox', { name: 'Название' });
    await user.clear(editor);
    await user.type(editor, 'Новое имя{Enter}');

    await waitFor(async () => {
      expect((await dbTask(task?.id ?? ''))?.title).toBe('Новое имя');
    });
  });

  it('typing inside the editor does not trigger row shortcuts', async () => {
    const user = userEvent.setup();
    const [task] = await seed('Задача');
    renderApp(<Harness />, env);
    await screen.findByText('Задача');
    act(() => {
      rowFor('Задача').focus();
    });
    await user.keyboard('e');
    const editor = await screen.findByRole('textbox', { name: 'Название' });
    await user.clear(editor);
    // D, T, 1–5, Space and Delete are all shortcuts on the row — but not inside the field.
    await user.type(editor, 'dt 3 12');
    expect(editor).toHaveValue('dt 3 12');
    expect(screen.queryByRole('textbox', { name: 'Изменить дату…' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect((await dbTask(task?.id ?? ''))?.title).toBe('Задача');
    expect((await dbTask(task?.id ?? ''))?.difficulty).toBe('easy');
  });

  it('shortcuts work on the Russian layout (matched by physical key)', async () => {
    await seed('Задача');
    renderApp(<Harness />, env);
    await screen.findByText('Задача');
    const row = rowFor('Задача');
    act(() => {
      row.focus();
    });
    // Russian layout: the E key types "у".
    fireEvent.keyDown(row, { key: 'у', code: 'KeyE' });
    expect(await screen.findByRole('textbox', { name: 'Название' })).toBeInTheDocument();
  });

  it('D opens a date editor and "завтра" reschedules the task', async () => {
    const user = userEvent.setup();
    const [task] = await seed('Задача');
    renderApp(<Harness />, env);
    await screen.findByText('Задача');
    act(() => {
      rowFor('Задача').focus();
    });

    await user.keyboard('d');
    const field = await screen.findByRole('textbox', { name: 'Изменить дату…' });
    await user.clear(field);
    await user.type(field, 'через 3 дня{Enter}');

    await waitFor(async () => {
      const updated = await dbTask(task?.id ?? '');
      expect(updated?.scheduledDate).not.toBe(currentLogicalDate());
      expect(updated?.scheduledDate).not.toBeNull();
    });
  });

  it('T sets the time', async () => {
    const user = userEvent.setup();
    const [task] = await seed('Задача');
    renderApp(<Harness />, env);
    await screen.findByText('Задача');
    act(() => {
      rowFor('Задача').focus();
    });
    await user.keyboard('t');
    const field = await screen.findByRole('textbox', { name: 'Изменить время…' });
    await user.clear(field);
    await user.type(field, '1830{Enter}');
    await waitFor(async () => {
      expect((await dbTask(task?.id ?? ''))?.scheduledTime).toBe('18:30');
    });
  });

  it('keys 1–5 set the difficulty', async () => {
    const user = userEvent.setup();
    const [task] = await seed('Задача');
    renderApp(<Harness />, env);
    await screen.findByText('Задача');
    act(() => {
      rowFor('Задача').focus();
    });
    await user.keyboard('4');
    await waitFor(async () => {
      expect((await dbTask(task?.id ?? ''))?.difficulty).toBe('hard');
    });
    await user.keyboard('1');
    await waitFor(async () => {
      expect((await dbTask(task?.id ?? ''))?.difficulty).toBe('trivial');
    });
  });

  it('Enter opens the detail sheet for the task', async () => {
    const user = userEvent.setup();
    const [task] = await seed('Задача');
    renderApp(<Harness />, env);
    await screen.findByText('Задача');
    act(() => {
      rowFor('Задача').focus();
    });
    await user.keyboard('{Enter}');
    expect(useTasksUi.getState().detailId).toBe(task?.id);
  });
});

describe('deleting and reordering', () => {
  it('Delete removes the task and Ctrl+Z brings it back', async () => {
    const user = userEvent.setup();
    const [task] = await seed('Лишняя', 'Остаётся');
    renderApp(<Harness />, env);
    await screen.findByText('Лишняя');
    act(() => {
      rowFor('Лишняя').focus();
    });

    await user.keyboard('{Delete}');
    await waitFor(() => {
      expect(screen.queryByText('Лишняя')).not.toBeInTheDocument();
    });
    expect((await dbTask(task?.id ?? ''))?.deletedAt).not.toBeNull();

    await act(async () => {
      await undoStack.undo();
    });
    expect(await screen.findByText('Лишняя')).toBeInTheDocument();
  });

  it('Ctrl+ArrowDown moves the task down', async () => {
    const user = userEvent.setup();
    await seed('Первая', 'Вторая', 'Третья');
    renderApp(<Harness />, env);
    await screen.findByText('Первая');
    act(() => {
      rowFor('Первая').focus();
    });

    await user.keyboard('{Control>}{ArrowDown}{/Control}');

    await waitFor(() => {
      expect(rows().map((row) => row.textContent?.slice(0, 7))).toEqual([
        expect.stringContaining('Вторая'),
        expect.stringContaining('Первая'),
        expect.stringContaining('Третья'),
      ]);
    });
    // Focus follows the moved row.
    expect(rowFor('Первая')).toHaveFocus();
  });

  it('Ctrl+ArrowUp on the first row does nothing', async () => {
    const user = userEvent.setup();
    await seed('Первая', 'Вторая');
    renderApp(<Harness />, env);
    await screen.findByText('Первая');
    act(() => {
      rowFor('Первая').focus();
    });
    await user.keyboard('{Control>}{ArrowUp}{/Control}');
    expect(rows()[0]).toHaveTextContent('Первая');
  });
});

describe('subtasks from the keyboard', () => {
  it('Tab indents a task under the one above; Shift+Tab outdents it', async () => {
    const user = userEvent.setup();
    const [first, second] = await seed('Родитель', 'Ребёнок');
    renderApp(<Harness />, env);
    await screen.findByText('Родитель');
    act(() => {
      rowFor('Ребёнок').focus();
    });

    await user.keyboard('{Tab}');
    await waitFor(async () => {
      expect((await dbTask(second?.id ?? ''))?.parentTaskId).toBe(first?.id);
    });
    // The subtask is still shown, indented under its parent.
    expect(await screen.findByText('Ребёнок')).toBeInTheDocument();

    act(() => {
      rowFor('Ребёнок').focus();
    });
    await user.keyboard('{Shift>}{Tab}{/Shift}');
    await waitFor(async () => {
      expect((await dbTask(second?.id ?? ''))?.parentTaskId).toBeNull();
    });
  });

  it('Tab on the first row leaves the keyboard focus model alone', async () => {
    await seed('Единственная');
    renderApp(<Harness />, env);
    await screen.findByText('Единственная');
    const row = rowFor('Единственная');
    act(() => {
      row.focus();
    });
    const notPrevented = fireEvent.keyDown(row, { key: 'Tab', code: 'Tab' });
    expect(notPrevented).toBe(true);
  });
});
