/**
 * Editor behaviours that are not decorations: `[[` and `#tag` completion, Ctrl+click on links,
 * pasting and dropping images.
 */
import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { nameKey } from '@/domain/notes/text';
import { noteContextFacet } from './context';

const MAX_OPTIONS = 40;

function rank(label: string, key: string): number {
  const k = nameKey(label);
  if (key === '') return 3;
  if (k === key) return 0;
  if (k.startsWith(key)) return 1;
  if (k.includes(key)) return 2;
  return -1;
}

/** Replaces the typed text with `text` and closes the link (`]]`) unless it is already closed. */
function applyLink(text: string): Completion['apply'] {
  return (view, _completion, from, to) => {
    const closing = view.state.doc.sliceString(to, to + 2) === ']]' ? '' : ']]';
    view.dispatch({
      changes: { from, to, insert: `${text}${closing}` },
      selection: { anchor: from + text.length + 2 },
      userEvent: 'input.complete',
    });
  };
}

export async function linkSource(cc: CompletionContext): Promise<CompletionResult | null> {
  const context = cc.state.facet(noteContextFacet);
  if (!context) return null;
  const before = cc.matchBefore(/\[\[[^\]\n]*/);
  if (!before) return null;
  const query = before.text.slice(2);
  const from = before.from + 2;
  const hash = query.indexOf('#');

  if (hash >= 0) {
    const note = query.slice(0, hash);
    const key = nameKey(query.slice(hash + 1));
    const headings = await context.headingsFor(note);
    const options: Completion[] = headings
      .filter((h) => key === '' || nameKey(h).includes(key))
      .slice(0, MAX_OPTIONS)
      .map((h) => ({
        label: `${note}#${h}`,
        displayLabel: h,
        type: 'heading',
        apply: applyLink(`${note}#${h}`),
      }));
    return { from, options, filter: false, validFor: /^[^\]\n]*$/ };
  }

  const key = nameKey(query);
  const scored = context
    .linkTargets()
    .map((target) => ({ target, score: rank(target.label, key) }))
    .filter((item) => item.score >= 0)
    .sort((a, b) => a.score - b.score || a.target.label.localeCompare(b.target.label, 'ru'))
    .slice(0, MAX_OPTIONS);
  const options: Completion[] = scored.map(({ target }) => ({
    label: target.label,
    detail:
      target.kind === 'alias'
        ? `${context.kindLabel('alias')} → ${target.detail}`
        : context.kindLabel(target.kind),
    type: target.kind,
    apply: applyLink(target.insert),
  }));
  return { from, options, filter: false, validFor: /^[^\]\n#]*$/ };
}

export function tagSource(cc: CompletionContext): CompletionResult | null {
  const context = cc.state.facet(noteContextFacet);
  if (!context) return null;
  const before = cc.matchBefore(/(^|[\s([{,;>])#[\p{L}\p{N}_/-]*/u);
  if (!before) return null;
  const hashAt = before.text.indexOf('#');
  const query = before.text.slice(hashAt + 1);
  if (query === '' && !cc.explicit) return null;
  const key = nameKey(query);
  const options: Completion[] = context
    .tags()
    .filter((tag) => key === '' || nameKey(tag).includes(key))
    .slice(0, MAX_OPTIONS)
    .map((tag) => ({ label: tag, type: 'tag', detail: '#' }));
  return { from: before.from + hashAt + 1, options, validFor: /^[\p{L}\p{N}_/-]*$/u };
}

async function insertImages(view: EditorView, files: File[], at: number | null): Promise<void> {
  const context = view.state.facet(noteContextFacet);
  if (!context || context.readOnly) return;
  const embeds: string[] = [];
  for (const file of files) {
    const name = await context.saveImage(file);
    if (name) embeds.push(`![[${name}]]`);
  }
  if (embeds.length === 0) return;
  const pos = at ?? view.state.selection.main.head;
  const insert = `${embeds.join('\n')}\n`;
  view.dispatch({
    changes: { from: pos, insert },
    selection: { anchor: pos + insert.length },
    userEvent: 'input.paste',
  });
}

function imageFiles(list: FileList | null | undefined): File[] {
  return Array.from(list ?? []).filter((file) => file.type.startsWith('image/'));
}

export function editorBehaviors(): Extension[] {
  return [
    autocompletion({
      override: [linkSource, tagSource],
      icons: false,
      activateOnTyping: true,
      closeOnBlur: true,
    }),
    EditorView.domEventHandlers({
      mousedown(event, view) {
        if (!(event.ctrlKey || event.metaKey) || event.button !== 0) return false;
        const context = view.state.facet(noteContextFacet);
        const element = (event.target as HTMLElement | null)?.closest<HTMLElement>(
          '[data-wikilink], [data-href]',
        );
        if (!context || !element) return false;
        event.preventDefault();
        if (element.dataset.wikilink !== undefined) {
          const heading = element.dataset.heading;
          context.openLink(
            element.dataset.wikilink,
            heading === undefined || heading === '' ? null : heading,
          );
        } else if (element.dataset.href) {
          context.openLink(element.dataset.href, null);
        }
        return true;
      },
      paste(event, view) {
        const files = imageFiles(event.clipboardData?.files);
        if (files.length === 0) return false;
        event.preventDefault();
        void insertImages(view, files, null);
        return true;
      },
      drop(event, view) {
        const files = imageFiles(event.dataTransfer?.files);
        if (files.length === 0) return false;
        event.preventDefault();
        void insertImages(view, files, view.posAtCoords({ x: event.clientX, y: event.clientY }));
        return true;
      },
    }),
  ];
}
