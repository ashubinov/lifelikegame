// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupNotesEnv, type NotesEnv } from '@tests/utils/notesEnv';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { getEditorSession } from '../actions';
import { NotesPage } from './NotesPage';

// CodeMirror needs real layout; the editor itself is covered by the CodeMirror extension tests.
// Here a plain textarea stands in, which is enough to drive typing, saving and reloading.
vi.mock('./CodeEditor', () => ({
  CodeEditor: ({ value, onChange }: { value: string; onChange: (text: string) => void }) => (
    <textarea
      aria-label="editor"
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  ),
}));
// Sigma needs WebGL.
vi.mock('./GraphCanvas', () => ({
  GraphCanvas: ({ data }: { data: { nodes: { id: string; label: string }[] } }) => (
    <ul aria-label="graph">
      {data.nodes.map((node) => (
        <li key={node.id}>{node.label}</li>
      ))}
    </ul>
  ),
}));

let env: AppEnv;
let notes: NotesEnv;

beforeEach(async () => {
  env = await setupAppEnv();
});

afterEach(() => {
  notes.dispose();
  env.dispose();
});

async function open(
  files: Record<string, string>,
  settings: Parameters<typeof setupNotesEnv>[2] = {},
): Promise<void> {
  notes = await setupNotesEnv(env, files, settings);
  await renderInRouter(env, <NotesPage />);
}

const SEED = {
  'Notes/Alpha.md': '# Alpha\n\nSee [[Beta]] and #idea.\n\n## Details\n- [ ] first\n',
  'Notes/Beta.md': 'Beta links back to [[Alpha]]. Ёжик в тумане.',
  'Notes/Sub/Gamma.md': 'Gamma',
};

describe('NotesPage', () => {
  it('shows the notes of the vault and opens one in the editor', async () => {
    await open(SEED);
    const tree = await screen.findByRole('navigation', { name: 'Файлы заметок' });
    await userEvent.click(
      await within(tree)
        .findByRole('button', { name: /Notes/ })
        .catch(() => within(tree).getByText('Notes')),
    );
    await userEvent.click(await within(tree).findByText('Alpha'));
    expect(await screen.findByLabelText('editor')).toHaveValue(SEED['Notes/Alpha.md']);
    expect(screen.getByLabelText('Название заметки')).toHaveValue('Alpha');
  });

  it('autosaves what is typed and shows the saved state', async () => {
    await open(SEED);
    await getEditorSession().open('Notes/Beta.md');
    const editor = await screen.findByLabelText('editor');
    fireEvent.change(editor, { target: { value: 'Beta changed' } });
    await waitFor(
      () => {
        expect(notes.fs.text('Notes/Beta.md')).toBe('Beta changed');
      },
      {
        timeout: 3000,
      },
    );
    expect(await screen.findByText('Сохранено')).toBeInTheDocument();
  });

  it('lists backlinks and the outline of the open note', async () => {
    await open(SEED);
    await getEditorSession().open('Notes/Alpha.md');
    const panel = await screen.findByRole('complementary', { name: 'Сведения о заметке' });
    expect(await within(panel).findByRole('button', { name: /Beta/ })).toBeInTheDocument(); // Beta links to Alpha
    expect(within(panel).getByText('Details')).toBeInTheDocument();
  });

  it('finds notes by full-text search, ё and е alike, with the match highlighted', async () => {
    await open(SEED);
    await userEvent.type(await screen.findByPlaceholderText('Поиск по заметкам'), 'ежик');
    const results = await screen.findByRole('list', { name: 'Результаты поиска' });
    expect(await within(results).findByText('Beta')).toBeInTheDocument();
    expect(results.querySelector('mark')?.textContent?.toLowerCase()).toBe('ежик');
  });

  it('creates a note from the dialog and opens it', async () => {
    await open(SEED);
    await userEvent.click((await screen.findAllByRole('button', { name: 'Новая заметка' }))[0]!);
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Название'), 'Моя идея');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Создать' }));
    await waitFor(() => {
      expect(notes.fs.files()).toContain('Notes/Моя идея.md');
    });
    expect(await screen.findByLabelText('Название заметки')).toHaveValue('Моя идея');
  });

  it('renames a note from its title and rewrites the links in other notes', async () => {
    await open(SEED);
    await getEditorSession().open('Notes/Alpha.md');
    const title = await screen.findByLabelText('Название заметки');
    await userEvent.clear(title);
    await userEvent.type(title, 'Omega{Enter}');
    await waitFor(() => {
      expect(notes.fs.files()).toContain('Notes/Omega.md');
    });
    expect(notes.fs.text('Notes/Beta.md')).toContain('[[Omega]]');
    // The open tab follows the rename.
    expect(await screen.findByLabelText('Название заметки')).toHaveValue('Omega');
  });

  it('keeps unsaved edits when the file changes outside and offers to choose', async () => {
    await open(SEED);
    await getEditorSession().open('Notes/Beta.md');
    const editor = await screen.findByLabelText('editor');
    fireEvent.change(editor, { target: { value: 'my local edit' } });
    await act(async () => {
      notes.fs.externalWrite('Notes/Beta.md', 'edited in Obsidian');
      await notes.runtime.index.applyChanges([{ path: 'Notes/Beta.md', state: 'present' }]);
    });
    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('Файл изменён снаружи');
    expect(screen.getByLabelText('editor')).toHaveValue('my local edit');
    expect(notes.fs.text('Notes/Beta.md')).toBe('edited in Obsidian'); // not overwritten

    await userEvent.click(within(banner).getByRole('button', { name: 'Показать разницу' }));
    expect(await screen.findByLabelText(/Разница между вашей версией/)).toHaveTextContent(
      'edited in Obsidian',
    );
    await userEvent.click(within(banner).getByRole('button', { name: 'Загрузить версию с диска' }));
    await waitFor(() => expect(screen.getByLabelText('editor')).toHaveValue('edited in Obsidian'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reloads silently when the file changes outside and there are no local edits', async () => {
    await open(SEED);
    await getEditorSession().open('Notes/Beta.md');
    await screen.findByLabelText('editor');
    await act(async () => {
      notes.fs.externalWrite('Notes/Beta.md', 'fresh from disk');
      await notes.runtime.index.applyChanges([{ path: 'Notes/Beta.md', state: 'present' }]);
    });
    await waitFor(() => expect(screen.getByLabelText('editor')).toHaveValue('fresh from disk'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows notes outside the app folder of an Obsidian vault as read-only', async () => {
    await open(
      { 'Personal/Diary.md': 'private', 'LifeLikeGame/Notes/Mine.md': 'mine' },
      { 'vault.mode': 'obsidian', 'vault.path': 'C:/Vault' },
    );
    await getEditorSession().open('Personal/Diary.md');
    expect(
      await screen.findByText(/вне папки приложения — её можно читать и искать/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Название заметки')).toHaveAttribute('readonly');
  });

  it('switches to reading mode: wikilinks become links, checkboxes toggle the text', async () => {
    await open(SEED);
    await getEditorSession().open('Notes/Alpha.md');
    await userEvent.click(await screen.findByRole('radio', { name: 'Чтение' }));
    const link = await screen.findByRole('link', { name: 'Beta' });
    expect(link).toHaveAttribute('data-wikilink', 'Beta');
    const box = screen.getByRole('checkbox');
    await userEvent.click(box);
    await waitFor(
      () => {
        expect(notes.fs.text('Notes/Alpha.md')).toContain('- [x] first');
      },
      {
        timeout: 3000,
      },
    );
  });

  it('explains a vault that cannot be opened', async () => {
    notes = await setupNotesEnv(env, {}, { 'vault.mode': 'obsidian', 'vault.path': null });
    // No path: the built-in vault is used instead, so force a failure of the file system.
    notes.dispose();
    notes = await setupNotesEnv(env, {});
    const { useVaultStatus } = await import('../runtime');
    act(() => {
      useVaultStatus.setState({ state: 'error', error: 'boom' });
    });
    await renderInRouter(env, <NotesPage />);
    expect(await screen.findByText('Хранилище недоступно')).toBeInTheDocument();
    expect(screen.getByText('boom')).toBeInTheDocument();
  });
});
