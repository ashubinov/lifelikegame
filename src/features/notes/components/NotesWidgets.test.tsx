// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupNotesEnv, type NotesEnv } from '@tests/utils/notesEnv';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderApp } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { getGoalService } from '../../goals/actions';
import { useSettingsStore } from '../../settings/store';
import { NotesSettings } from '../../settings/components/NotesSettings';
import type { NoteContext } from '../cm/context';
import { remarkWikilinks } from '../reading/remarkWikilinks';
import { CodeEditor } from './CodeEditor';
import { EntityNotes } from './EntityNotes';
import { GraphPage } from './GraphPage';

const graphProps: {
  highlight: ReadonlySet<string> | null;
  data: { nodes: { label: string }[] };
}[] = [];
vi.mock('./GraphCanvas', () => ({
  GraphCanvas: (props: {
    data: { nodes: { id: string; label: string }[] };
    highlight: ReadonlySet<string> | null;
  }) => {
    graphProps.push(props);
    return (
      <ul aria-label="graph">
        {props.data.nodes.map((node) => (
          <li key={node.id}>{node.label}</li>
        ))}
      </ul>
    );
  },
}));

let env: AppEnv;
let notes: NotesEnv | undefined;

beforeEach(async () => {
  env = await setupAppEnv();
  graphProps.length = 0;
});

afterEach(() => {
  notes?.dispose();
  notes = undefined;
  env.dispose();
});

describe('remark wikilinks plugin', () => {
  const tree = (md: string) => {
    const processor = unified().use(remarkParse).use(remarkGfm).use(remarkWikilinks);
    return processor.runSync(processor.parse(md));
  };
  const flat = (node: unknown): unknown[] => {
    const n = node as { children?: unknown[] };
    return [node, ...(n.children ?? []).flatMap(flat)];
  };

  it('turns wikilinks, embeds and tags into links and images, but not code', () => {
    const nodes = flat(
      tree('See [[Note#Part|shown]], ![[pic.png]] and #tag.\n\n`[[code]]`\n\n```\n[[fenced]]\n```'),
    );
    const links = nodes.filter((n) => (n as { type: string }).type === 'link') as {
      url: string;
      title: string | null;
      children: { value: string }[];
    }[];
    expect(links.map((l) => [l.url, l.children[0]?.value])).toEqual([
      ['wikilink:Note', 'shown'],
      ['tag:tag', '#tag'],
    ]);
    expect(links[0]?.title).toBe('Part');
    const images = nodes.filter((n) => (n as { type: string }).type === 'image') as {
      url: string;
    }[];
    expect(images.map((i) => i.url)).toEqual(['wikiembed:pic.png']);
    expect(nodes.some((n) => (n as { value?: string }).value === '[[code]]')).toBe(true);
  });
});

describe('CodeEditor (real CodeMirror)', () => {
  const context: NoteContext = {
    path: 'a.md',
    readOnly: false,
    resolveLink: () => 'exists',
    linkTargets: () => [],
    headingsFor: () => Promise.resolve([]),
    tags: () => [],
    openLink: () => undefined,
    loadImage: () => Promise.resolve(null),
    saveImage: () => Promise.resolve(null),
    kindLabel: (kind) => kind,
  };

  it('mounts, shows the text with live preview, and reports edits', async () => {
    notes = await setupNotesEnv(env, {});
    const onChange = vi.fn();
    const { container } = render(
      <CodeEditor
        context={context}
        value={'# Title\n\nHello [[World]]'}
        mode="live"
        vim={false}
        spellcheck={false}
        fontFamily="sans"
        placeholder=""
        onChange={onChange}
        onSave={() => undefined}
      />,
    );
    const content = container.querySelector('.cm-content');
    expect(content).not.toBeNull();
    expect(content?.textContent).toContain('Hello');
    expect(content?.querySelector('.cm-wikilink')?.textContent).toBe('World');
    expect(container.querySelector('.cm-md-h1')).not.toBeNull();
    // A programmatic reload (value prop) must not be reported back as an edit.
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('GraphPage', () => {
  it('shows the notes and entities, and filters orphans', async () => {
    const vault = await setupNotesEnv(env, {
      'Notes/A.md': 'to [[B]]',
      'Notes/B.md': 'b',
      'Notes/Lonely.md': 'alone',
    });
    notes = vault;
    await getGoalService().createGoal({ title: 'Big goal' });
    await act(async () => {
      await vault.runtime.mirror.flush();
    });
    await renderInRouter(env, <GraphPage />);
    const graph = await screen.findByRole('list', { name: 'graph' });
    await waitFor(() => {
      expect(within(graph).getByText('Lonely')).toBeInTheDocument();
    });
    expect(within(graph).getByText('Big goal')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Узлов: \d+ · связей: 1/);

    await userEvent.type(screen.getByPlaceholderText('Подсветить узлы по названию'), 'big');
    await waitFor(() => {
      expect(graphProps.at(-1)?.highlight?.size).toBe(1);
    });

    await userEvent.click(screen.getByRole('switch', { name: 'Заметки без связей' }));
    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'graph' })).queryByText('Lonely')).toBeNull();
    });
  });

  it('adds a colour group from a query', async () => {
    notes = await setupNotesEnv(env, { 'Notes/A.md': 'a' });
    await renderInRouter(env, <GraphPage />);
    await userEvent.type(
      await screen.findByLabelText('path:Journal tag:#rust type:goal'),
      'path:Notes{Enter}',
    );
    await waitFor(() => {
      expect(useSettingsStore.getState().settings['graph.groups']).toHaveLength(1);
    });
    expect(useSettingsStore.getState().settings['graph.groups'][0]?.query).toBe('path:Notes');
  });
});

describe('EntityNotes', () => {
  it('shows the mirror note, the mentions and creates a linked note', async () => {
    const vault = await setupNotesEnv(env, {
      'Notes/Journal.md': 'worked on [[Learn Rust]] today',
    });
    notes = vault;
    const goal = await getGoalService().createGoal({ title: 'Learn Rust' });
    await act(async () => {
      await vault.runtime.mirror.flush();
    });
    const stored = await env.repos.goals.get(goal.id);
    expect(stored?.notePath).toBe('Goals/Learn Rust.md');
    renderApp(
      <EntityNotes
        type="goal"
        id={goal.id}
        title="Learn Rust"
        notePath={stored?.notePath ?? null}
      />,
      env,
    );
    expect(screen.getByRole('button', { name: /Открыть заметку/ })).toBeInTheDocument();
    expect(await screen.findByText('Journal')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Создать заметку/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Создать' }));
    await waitFor(() => {
      expect(vault.fs.text('Notes/Learn Rust.md')).toBe('[[Learn Rust]]\n\n');
    });
  });

  it('says why there is no note when mirrors are off', async () => {
    notes = await setupNotesEnv(env, {}, { 'vault.mirror_goals': false });
    renderApp(<EntityNotes type="goal" id="g" title="G" notePath={null} />, env);
    expect(screen.getByText(/отключены в настройках/)).toBeInTheDocument();
  });
});

describe('NotesSettings', () => {
  it('switches between the built-in vault and Obsidian and shows the vault state', async () => {
    notes = await setupNotesEnv(env, { 'Notes/A.md': 'a' });
    renderApp(<NotesSettings />, env);
    expect(screen.getByText('1 заметка')).toBeInTheDocument();
    expect(screen.queryByLabelText('Папка хранилища Obsidian')).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Obsidian' }));
    expect(await screen.findByLabelText('Папка хранилища Obsidian')).toBeInTheDocument();
    expect(useSettingsStore.getState().settings['vault.mode']).toBe('obsidian');
    expect(screen.getByLabelText('Подпапка приложения')).toHaveValue('LifeLikeGame');
  });

  it('saves a folder name and ignores an empty one', async () => {
    notes = await setupNotesEnv(env, {});
    renderApp(<NotesSettings />, env);
    const field = screen.getByLabelText('Папка целей');
    await userEvent.clear(field);
    await userEvent.type(field, 'Цели');
    await userEvent.tab();
    await waitFor(() => {
      expect(useSettingsStore.getState().settings['vault.goals_folder']).toBe('Цели');
    });
    // The field is re-created when the saved value changes: look it up again.
    const again = screen.getByLabelText('Папка целей');
    await userEvent.clear(again);
    await userEvent.tab();
    expect(useSettingsStore.getState().settings['vault.goals_folder']).toBe('Цели');
    expect(screen.getByLabelText('Папка целей')).toHaveValue('Цели');
  });
});
