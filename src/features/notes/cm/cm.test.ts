import { CompletionContext } from '@codemirror/autocomplete';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { linkSource, tagSource } from './behaviors';
import { noteContextFacet, refreshEffect, type NoteContext } from './context';
import { frontmatterRange, livePreviewField } from './livePreview';

const CONTEXT: NoteContext = {
  path: 'Notes/Current.md',
  readOnly: false,
  resolveLink: (target) => (target === 'Missing' ? 'missing' : 'exists'),
  linkTargets: () => [
    { label: 'Alpha', insert: 'Alpha', path: 'Notes/Alpha.md', kind: 'note', detail: 'Notes' },
    {
      label: 'Альфа',
      insert: 'Alpha|Альфа',
      path: 'Notes/Alpha.md',
      kind: 'alias',
      detail: 'Alpha',
    },
    {
      label: 'Learn Rust',
      insert: 'Learn Rust',
      path: 'Goals/Learn Rust.md',
      kind: 'goal',
      detail: 'Goals',
    },
    { label: 'Beta', insert: 'Beta', path: 'Notes/Beta.md', kind: 'note', detail: 'Notes' },
  ],
  headingsFor: (target) => Promise.resolve(target === 'Alpha' ? ['Intro', 'Details'] : []),
  tags: () => ['rust', 'area/health', 'идея'],
  openLink: () => undefined,
  loadImage: () => Promise.resolve(null),
  saveImage: () => Promise.resolve(null),
  kindLabel: (kind) => `<${kind}>`,
};

function stateOf(doc: string, cursor = 0, context: NoteContext = CONTEXT): EditorState {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [
      markdown({ base: markdownLanguage }),
      noteContextFacet.of(context),
      livePreviewField,
    ],
  });
  // The parser works in slices: finish it, then rebuild the decorations from the full tree.
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state.update({ effects: refreshEffect.of(null) }).state;
}

interface Deco {
  from: number;
  to: number;
  kind: 'hide' | 'widget' | 'mark' | 'line';
  cls: string;
  widget: string;
  text: string;
}

function decorations(state: EditorState): Deco[] {
  const out: Deco[] = [];
  const iter = state.field(livePreviewField).iter();
  while (iter.value) {
    const spec = iter.value.spec as { class?: string; widget?: { constructor: { name: string } } };
    const point = iter.value.point;
    out.push({
      from: iter.from,
      to: iter.to,
      kind: point ? (spec.widget ? 'widget' : 'hide') : iter.from === iter.to ? 'line' : 'mark',
      cls: spec.class ?? '',
      widget: spec.widget?.constructor.name ?? '',
      text: state.doc.sliceString(iter.from, iter.to),
    });
    iter.next();
  }
  return out;
}

const hidden = (state: EditorState): string[] =>
  decorations(state)
    .filter((d) => d.kind === 'hide')
    .map((d) => d.text);

describe('live preview', () => {
  it('hides heading markers on lines the cursor is not on, and shows them on the active line', () => {
    const doc = '# Title\n\nbody';
    expect(hidden(stateOf(doc, doc.length))).toContain('# ');
    expect(hidden(stateOf(doc, 3))).not.toContain('# ');
    expect(decorations(stateOf(doc, doc.length)).some((d) => d.cls.includes('cm-md-h1'))).toBe(
      true,
    );
  });

  it('hides emphasis marks unless the cursor is inside the formatted text', () => {
    const doc = 'a **bold** and `code` here';
    const away = stateOf(doc, 0);
    expect(hidden(away)).toEqual(expect.arrayContaining(['**', '`']));
    expect(decorations(away).some((d) => d.cls === 'cm-md-strong' && d.text === '**bold**')).toBe(
      true,
    );
    const inside = stateOf(doc, 5);
    expect(hidden(inside)).not.toContain('**');
    expect(hidden(inside)).toContain('`');
  });

  it('hides the markup of links but keeps the url for Ctrl+click', () => {
    const state = stateOf('see [site](https://x.y/z) now', 0);
    expect(hidden(state)).toEqual(expect.arrayContaining(['[', '](https://x.y/z)']));
    expect(decorations(state).find((d) => d.cls === 'cm-md-link')?.text).toBe('site');
  });

  it('turns task markers into checkbox widgets', () => {
    const state = stateOf('- [ ] open\n- [x] done', 0);
    const widgets = decorations(state).filter((d) => d.widget === 'CheckboxWidget');
    expect(widgets.map((d) => d.text)).toEqual(['[ ]', '[x]']);
    expect(decorations(state).some((d) => d.cls === 'cm-md-task-done')).toBe(true);
  });

  it('renders wikilinks as styled links, missing ones differently, raw while editing', () => {
    const doc = 'go [[Alpha]] or [[Notes/Beta|the beta]] or [[Missing]]';
    const away = stateOf(doc, 0);
    const links = decorations(away).filter((d) => d.cls.startsWith('cm-wikilink'));
    expect(links.map((d) => [d.text, d.cls])).toEqual([
      ['Alpha', 'cm-wikilink'],
      ['the beta', 'cm-wikilink'],
      ['Missing', 'cm-wikilink cm-wikilink-missing'],
    ]);
    expect(hidden(away)).toEqual(expect.arrayContaining(['[[', ']]', 'Notes/Beta|']));
    const editing = stateOf(doc, 6);
    expect(
      decorations(editing).some((d) => d.cls === 'cm-wikilink-raw' && d.text === '[[Alpha]]'),
    ).toBe(true);
  });

  it('embeds images and keeps non-image embeds as raw text', () => {
    const state = stateOf('![[pic.png]] and ![[note]]', 25);
    const widgets = decorations(state).filter((d) => d.widget === 'ImageWidget');
    expect(widgets.map((d) => d.text)).toEqual(['![[pic.png]]']);
  });

  it('hides the frontmatter block and marks tags, ignoring code', () => {
    const doc = '---\ntags: [a]\n---\nText #idea and `#notag`\n```\n#code [[nolink]]\n```';
    const state = stateOf(doc, doc.length);
    expect(frontmatterRange(state)).toEqual({ from: 0, to: 17 });
    expect(decorations(state).some((d) => d.kind === 'hide' && d.from === 0 && d.to === 17)).toBe(
      true,
    );
    const tags = decorations(state).filter((d) => d.cls === 'cm-md-tag');
    expect(tags.map((d) => d.text)).toEqual(['#idea']);
    expect(decorations(state).filter((d) => d.cls.startsWith('cm-wikilink'))).toEqual([]);
  });

  it('does not treat text without a closing fence as frontmatter', () => {
    expect(frontmatterRange(stateOf('---\nno end', 0))).toBeNull();
    expect(frontmatterRange(stateOf('plain', 0))).toBeNull();
  });
});

function completion(doc: string, explicit = false): CompletionContext {
  return new CompletionContext(stateOf(doc, doc.length), doc.length, explicit);
}

describe('completion', () => {
  it('offers notes, aliases and entities after [[ with a kind badge', async () => {
    const result = await linkSource(completion('text [[al'));
    expect(result?.from).toBe(7);
    expect(result?.options.map((o) => [o.label, o.detail])).toEqual([['Alpha', '<note>']]);
    const alias = await linkSource(completion('[[альф'));
    expect(alias?.options.map((o) => [o.label, o.detail])).toEqual([['Альфа', '<alias> → Alpha']]);
    const goals = await linkSource(completion('[[rust'));
    expect(goals?.options.map((o) => [o.label, o.type, o.detail])).toEqual([
      ['Learn Rust', 'goal', '<goal>'],
    ]);
  });

  it('lists everything for an empty query and nothing outside a link', async () => {
    expect((await linkSource(completion('[[')))?.options).toHaveLength(4);
    expect(await linkSource(completion('plain text'))).toBeNull();
    expect(await linkSource(completion('[[done]] and more'))).toBeNull();
  });

  it('offers headings after #', async () => {
    const result = await linkSource(completion('[[Alpha#'));
    expect(result?.options.map((o) => o.label)).toEqual(['Alpha#Intro', 'Alpha#Details']);
    expect((await linkSource(completion('[[Beta#')))?.options).toEqual([]);
  });

  it('completes tags, but not the # of a heading', () => {
    const result = tagSource(completion('note #ru'));
    expect(result?.options.map((o) => o.label)).toEqual(['rust']);
    expect(result?.from).toBe(6);
    expect(tagSource(completion('#'))).toBeNull();
    expect(tagSource(completion('# Title'))).toBeNull();
    expect(tagSource(completion('#', true))?.options).toHaveLength(3);
  });
});
