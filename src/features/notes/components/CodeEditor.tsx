import { closeBrackets } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Annotation, Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, drawSelection, keymap, placeholder as placeholderExt } from '@codemirror/view';
import { useEffect, useRef, type ReactElement } from 'react';
import { parseHeadings } from '@/domain/notes/parse';
import { bus } from '@/services/bus';
import { editorBehaviors } from '../cm/behaviors';
import { noteContextFacet, refreshEffect, type NoteContext } from '../cm/context';
import { livePreviewField } from '../cm/livePreview';
import { editorTheme, sourceHighlighting } from '../cm/theme';
import { useNotesUi } from '../store';

/** Marks changes that come from outside (a reload from disk): they must not be saved back. */
const syncAnnotation = Annotation.define<boolean>();

export type EditorMode = 'live' | 'source';

interface Props {
  context: NoteContext;
  value: string;
  mode: EditorMode;
  vim: boolean;
  spellcheck: boolean;
  fontFamily: 'sans' | 'mono';
  placeholder: string;
  onChange: (text: string) => void;
  onSave: () => void;
}

async function loadVim(): Promise<Extension> {
  const { vim } = await import('@replit/codemirror-vim');
  return vim();
}

/**
 * CodeMirror 6 with Markdown, live preview, wikilink / tag completion, image paste, search, history
 * and optional Vim keys. One view serves all tabs: switching notes swaps the editor state, so
 * every note keeps its own undo history and cursor.
 */
export function CodeEditor(props: Props): ReactElement {
  const { context, value, mode, vim, spellcheck, fontFamily } = props;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const states = useRef(new Map<string, EditorState>());
  const current = useRef(props);
  useEffect(() => {
    current.current = props;
  });
  const compartments = useRef({
    mode: new Compartment(),
    context: new Compartment(),
    theme: new Compartment(),
    vim: new Compartment(),
    spell: new Compartment(),
  });

  const buildState = (doc: string): EditorState => {
    const p = current.current;
    const c = compartments.current;
    return EditorState.create({
      doc,
      extensions: [
        history(),
        drawSelection(),
        closeBrackets(),
        highlightSelectionMatches(),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        sourceHighlighting,
        EditorView.lineWrapping,
        editorBehaviors(),
        c.vim.of([]),
        keymap.of([
          {
            key: 'Mod-s',
            preventDefault: true,
            run: () => {
              current.current.onSave();
              return true;
            },
          },
          ...searchKeymap,
          ...historyKeymap,
          ...defaultKeymap,
        ]),
        c.context.of([
          noteContextFacet.of(p.context),
          EditorState.readOnly.of(p.context.readOnly),
          EditorView.editable.of(!p.context.readOnly),
        ]),
        c.mode.of(p.mode === 'live' ? livePreviewField : []),
        c.theme.of(editorTheme(p.fontFamily)),
        c.spell.of(
          EditorView.contentAttributes.of({ spellcheck: p.spellcheck ? 'true' : 'false' }),
        ),
        placeholderExt(p.placeholder),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          if (update.transactions.some((tr) => tr.annotation(syncAnnotation))) return;
          current.current.onChange(update.state.doc.toString());
        }),
      ],
    });
  };

  // Create the view once.
  useEffect(() => {
    if (!host.current) return undefined;
    const editor = new EditorView({
      state: buildState(current.current.value),
      parent: host.current,
    });
    view.current = editor;
    const statesMap = states.current;
    const off = bus.on('notes.changed', () => {
      editor.dispatch({ effects: refreshEffect.of(null) });
    });
    return () => {
      off();
      editor.destroy();
      view.current = null;
      statesMap.clear();
    };
  }, []);

  // Switching notes swaps the whole state (own undo history and cursor per note).
  const lastPath = useRef(context.path);
  useEffect(() => {
    const editor = view.current;
    if (!editor || lastPath.current === context.path) return;
    states.current.set(lastPath.current, editor.state);
    lastPath.current = context.path;
    const saved = states.current.get(context.path);
    const next =
      saved?.doc.toString() === current.current.value ? saved : buildState(current.current.value);
    editor.setState(next);
    // A restored state keeps its old facet values: refresh the note context.
    editor.dispatch({
      effects: compartments.current.context.reconfigure([
        noteContextFacet.of(current.current.context),
        EditorState.readOnly.of(current.current.context.readOnly),
        EditorView.editable.of(!current.current.context.readOnly),
      ]),
    });
    editor.focus();
  }, [context.path]);

  // Text changed from outside (reload from disk, a rename of the title…).
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const doc = editor.state.doc.toString();
    if (doc === value) return;
    editor.dispatch({
      changes: { from: 0, to: doc.length, insert: value },
      selection: { anchor: Math.min(editor.state.selection.main.head, value.length) },
      annotations: syncAnnotation.of(true),
    });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.mode.reconfigure(mode === 'live' ? livePreviewField : []),
    });
  }, [mode]);

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.context.reconfigure([
        noteContextFacet.of(context),
        EditorState.readOnly.of(context.readOnly),
        EditorView.editable.of(!context.readOnly),
      ]),
    });
  }, [context]);

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.theme.reconfigure(editorTheme(fontFamily)),
    });
  }, [fontFamily]);

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.spell.reconfigure(
        EditorView.contentAttributes.of({ spellcheck: spellcheck ? 'true' : 'false' }),
      ),
    });
  }, [spellcheck]);

  useEffect(() => {
    let cancelled = false;
    if (!vim) {
      view.current?.dispatch({ effects: compartments.current.vim.reconfigure([]) });
      return undefined;
    }
    loadVim()
      .then((extension) => {
        if (!cancelled)
          view.current?.dispatch({ effects: compartments.current.vim.reconfigure(extension) });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [vim]);

  // "Go to heading / line" requests from the outline and from links.
  const jump = useNotesUi((state) => state.jump);
  useEffect(() => {
    const editor = view.current;
    if (jump?.path !== context.path || !editor) return;
    const doc = editor.state.doc;
    let pos: number | null = null;
    if (jump.line !== null && jump.line >= 1 && jump.line <= doc.lines)
      pos = doc.line(jump.line).from;
    else if (jump.heading) {
      const wanted = jump.heading.trim().toLowerCase();
      const found = parseHeadings(doc.toString()).find((h) => h.text.toLowerCase() === wanted);
      if (found && found.line <= doc.lines) pos = doc.line(found.line).from;
    }
    if (pos !== null) {
      editor.dispatch({
        selection: { anchor: pos },
        effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 24 }),
      });
      editor.focus();
    }
    useNotesUi.getState().clearJump();
  }, [jump, context.path]);

  return <div ref={host} className="h-full min-h-0 overflow-hidden" data-testid="code-editor" />;
}
