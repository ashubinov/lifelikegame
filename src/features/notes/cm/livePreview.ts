/**
 * Live preview (docs/features/notes-and-graph.md "Editor"): Markdown markup is hidden on every
 * line the cursor is not on — headings, bold / italic / code / strikethrough, links, quotes —
 * checkboxes become real checkboxes, wikilinks become styled links and `![[image]]` shows the
 * image. The text itself is never changed; moving the cursor into a line shows the source.
 *
 * It is a StateField because it replaces ranges that span line breaks (the frontmatter), which a
 * ViewPlugin may not do.
 */
import { syntaxTree } from '@codemirror/language';
import { type EditorState, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { isAttachmentTarget } from '@/domain/notes/links';
import { noteContextFacet, refreshEffect } from './context';

/** Above this size the preview is skipped and the note shows as plain source. */
const MAX_PREVIEW_CHARS = 400_000;

const WIKILINK = /(!?)\[\[([^[\]\n|#]*)(#[^[\]\n|]*)?(?:\|([^[\]\n]*))?\]\]/g;
const TAG = /(^|[\s([{,;>])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;

function touches(state: EditorState, from: number, to: number): boolean {
  for (const range of state.selection.ranges) {
    if (range.from <= to && range.to >= from) return true;
  }
  return false;
}

/** `[from, to]` of the frontmatter block (through the end of its closing fence), if any. */
export function frontmatterRange(state: EditorState): { from: number; to: number } | null {
  const doc = state.doc;
  if (
    doc.lines < 2 ||
    doc.line(1).text.replaceAll(String.fromCharCode(0xfeff), '').trimEnd() !== '---'
  )
    return null;
  for (let n = 2; n <= Math.min(doc.lines, 500); n += 1) {
    const text = doc.line(n).text.trimEnd();
    if (text === '---' || text === '...') return { from: 0, to: doc.line(n).to };
  }
  return null;
}

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly interactive: boolean,
  ) {
    super();
  }
  override eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked && other.interactive === this.interactive;
  }
  override toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-md-checkbox';
    box.checked = this.checked;
    box.disabled = !this.interactive;
    box.addEventListener('mousedown', (event) => {
      event.preventDefault();
      if (!this.interactive) return;
      const pos = view.posAtDOM(box);
      const marker = view.state.doc.sliceString(pos, pos + 3);
      if (!/^\[[ xX]\]$/.test(marker)) return;
      view.dispatch({
        changes: { from: pos, to: pos + 3, insert: this.checked ? '[ ]' : '[x]' },
        userEvent: 'input.toggle',
      });
    });
    return box;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

class RuleWidget extends WidgetType {
  override toDOM(): HTMLElement {
    const hr = document.createElement('hr');
    hr.className = 'cm-md-hr';
    return hr;
  }
  override eq(): boolean {
    return true;
  }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly name: string,
    readonly width: number | null,
  ) {
    super();
  }
  override eq(other: ImageWidget): boolean {
    return other.name === this.name && other.width === this.width;
  }
  override toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('span');
    wrap.className = 'cm-md-embed';
    const context = view.state.facet(noteContextFacet);
    const img = document.createElement('img');
    img.alt = this.name;
    img.className = 'cm-md-image';
    if (this.width) img.style.width = `${String(this.width)}px`;
    wrap.append(img);
    if (context) {
      context
        .loadImage(this.name)
        .then((url) => {
          if (url) img.src = url;
          else wrap.textContent = this.name;
        })
        .catch(() => {
          wrap.textContent = this.name;
        });
    } else {
      wrap.textContent = this.name;
    }
    return wrap;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

const hide = Decoration.replace({});

function lineNumbers(state: EditorState, from: number, to: number): number[] {
  const out: number[] = [];
  const first = state.doc.lineAt(from).number;
  const last = state.doc.lineAt(Math.max(from, to - 1)).number;
  for (let n = first; n <= last; n += 1) out.push(n);
  return out;
}

function build(state: EditorState): DecorationSet {
  const doc = state.doc;
  if (doc.length > MAX_PREVIEW_CHARS) return Decoration.none;
  const context = state.facet(noteContextFacet);
  const decos: Range<Decoration>[] = [];
  const codeLines = new Set<number>();
  const inlineCode: [number, number][] = [];

  const frontmatter = frontmatterRange(state);
  if (frontmatter) {
    decos.push(Decoration.replace({ block: true }).range(frontmatter.from, frontmatter.to));
  }
  const skipBefore = frontmatter ? frontmatter.to : -1;

  syntaxTree(state).iterate({
    enter: (ref) => {
      const { name, from, to } = ref;
      if (to <= skipBefore) return false;

      if (/^ATXHeading[1-6]$/.test(name)) {
        const level = name.slice(-1);
        for (const n of lineNumbers(state, from, to)) {
          decos.push(Decoration.line({ class: `cm-md-h cm-md-h${level}` }).range(doc.line(n).from));
        }
        return undefined;
      }
      if (name === 'HeaderMark') {
        const line = doc.lineAt(from);
        if (
          (ref.node.parent?.name ?? '').startsWith('ATXHeading') &&
          !touches(state, line.from, line.to)
        ) {
          decos.push(hide.range(from, Math.min(to + 1, line.to)));
        }
        return undefined;
      }
      if (name === 'FencedCode' || name === 'CodeBlock') {
        const lines = lineNumbers(state, from, to);
        lines.forEach((n, i) => {
          codeLines.add(n);
          const cls = [
            'cm-md-codeblock',
            i === 0 ? 'cm-md-codeblock-first' : '',
            i === lines.length - 1 ? 'cm-md-codeblock-last' : '',
          ]
            .filter(Boolean)
            .join(' ');
          decos.push(Decoration.line({ class: cls }).range(doc.line(n).from));
        });
        return false;
      }
      if (name === 'InlineCode') {
        inlineCode.push([from, to]);
      }
      const inline: Record<string, string> = {
        StrongEmphasis: 'cm-md-strong',
        Emphasis: 'cm-md-em',
        Strikethrough: 'cm-md-strike',
        InlineCode: 'cm-md-code',
      };
      const inlineClass = inline[name];
      if (inlineClass) {
        decos.push(Decoration.mark({ class: inlineClass }).range(from, to));
        if (!touches(state, from, to)) {
          for (const markName of ['EmphasisMark', 'StrikethroughMark', 'CodeMark']) {
            for (const mark of ref.node.getChildren(markName))
              decos.push(hide.range(mark.from, mark.to));
          }
        }
        return undefined;
      }
      if (name === 'Link') {
        const marks = ref.node.getChildren('LinkMark');
        const url = ref.node.getChild('URL');
        const open = marks[0];
        const close = marks[1];
        if (open && close && url) {
          const href = doc.sliceString(url.from, url.to);
          decos.push(
            Decoration.mark({ class: 'cm-md-link', attributes: { 'data-href': href } }).range(
              open.to,
              close.from,
            ),
          );
          if (!touches(state, from, to)) {
            decos.push(hide.range(open.from, open.to), hide.range(close.from, to));
          }
        }
        return undefined;
      }
      if (name === 'Blockquote') {
        for (const n of lineNumbers(state, from, to)) {
          decos.push(Decoration.line({ class: 'cm-md-quote' }).range(doc.line(n).from));
        }
        return undefined;
      }
      if (name === 'QuoteMark') {
        const line = doc.lineAt(from);
        if (!touches(state, line.from, line.to))
          decos.push(hide.range(from, Math.min(to + 1, line.to)));
        return undefined;
      }
      if (name === 'TaskMarker') {
        const checked = /\[[xX]\]/.test(doc.sliceString(from, to));
        const line = doc.lineAt(from);
        if (checked) decos.push(Decoration.line({ class: 'cm-md-task-done' }).range(line.from));
        const caretInside = state.selection.ranges.some(
          (r) => r.empty && r.from > from && r.from < to,
        );
        if (!caretInside) {
          decos.push(
            Decoration.replace({
              widget: new CheckboxWidget(checked, !(context?.readOnly ?? false)),
            }).range(from, to),
          );
        }
        return undefined;
      }
      if (name === 'HorizontalRule') {
        const line = doc.lineAt(from);
        if (!touches(state, line.from, line.to)) {
          decos.push(Decoration.replace({ widget: new RuleWidget() }).range(from, to));
        }
        return undefined;
      }
      return undefined;
    },
  });

  const inCode = (pos: number): boolean => inlineCode.some(([a, b]) => pos >= a && pos < b);

  for (let n = 1; n <= doc.lines; n += 1) {
    if (codeLines.has(n)) continue;
    const line = doc.line(n);
    if (line.to <= skipBefore || line.length === 0) continue;
    const text = line.text;
    let masked = text;

    if (text.includes('[[')) {
      for (const m of text.matchAll(WIKILINK)) {
        const start = line.from + m.index;
        const end = start + m[0].length;
        masked =
          masked.slice(0, m.index) + ' '.repeat(m[0].length) + masked.slice(m.index + m[0].length);
        if (inCode(start)) continue;
        const embed = m[1] === '!';
        const target = (m[2] ?? '').trim();
        const heading = m[3] ? m[3].slice(1) : null;
        const alias = m[4];
        const raw = touches(state, start, end);
        if (embed) {
          if (!raw && isAttachmentTarget(target)) {
            const width = alias && /^\d{2,4}$/.test(alias.trim()) ? Number(alias.trim()) : null;
            decos.push(
              Decoration.replace({ widget: new ImageWidget(target, width) }).range(start, end),
            );
          } else {
            decos.push(Decoration.mark({ class: 'cm-wikilink-raw' }).range(start, end));
          }
          continue;
        }
        const missing = (context?.resolveLink(target) ?? 'exists') === 'missing' && target !== '';
        const attributes = { 'data-wikilink': target, 'data-heading': heading ?? '' };
        if (raw) {
          decos.push(Decoration.mark({ class: 'cm-wikilink-raw', attributes }).range(start, end));
          continue;
        }
        const cls = missing ? 'cm-wikilink cm-wikilink-missing' : 'cm-wikilink';
        const labelFrom = alias === undefined ? start + 2 : end - 2 - alias.length;
        decos.push(hide.range(start, start + 2));
        if (alias !== undefined) decos.push(hide.range(start + 2, labelFrom));
        decos.push(Decoration.mark({ class: cls, attributes }).range(labelFrom, end - 2));
        decos.push(hide.range(end - 2, end));
      }
    }

    if (text.includes('#')) {
      for (const m of masked.matchAll(TAG)) {
        const tagStart = line.from + m.index + (m[1]?.length ?? 0);
        if (inCode(tagStart)) continue;
        decos.push(
          Decoration.mark({ class: 'cm-md-tag' }).range(
            tagStart,
            line.from + m.index + m[0].length,
          ),
        );
      }
    }
  }

  return Decoration.set(decos, true);
}

export const livePreviewField = StateField.define<DecorationSet>({
  create: (state) => build(state),
  update(value, tr) {
    if (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(refreshEffect))) {
      return build(tr.state);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});
