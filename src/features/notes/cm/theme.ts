/**
 * Editor look, entirely from the design tokens so every theme works (docs/03-design-system.md).
 */
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

export function editorTheme(fontFamily: 'sans' | 'mono'): Extension {
  return EditorView.theme({
    '&': {
      height: '100%',
      color: 'var(--text)',
      backgroundColor: 'transparent',
      fontSize: 'calc(var(--font-size-base) * 1.04)',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily: fontFamily === 'mono' ? 'var(--font-mono)' : 'var(--font-sans)',
      lineHeight: '1.7',
      overflow: 'auto',
    },
    '.cm-content': {
      padding: '8px 0 64px',
      caretColor: 'var(--accent)',
      maxWidth: '760px',
      margin: '0 auto',
    },
    '.cm-line': { padding: '0 12px' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection':
      { backgroundColor: 'var(--accent-soft)' },
    '.cm-activeLine': { backgroundColor: 'transparent' },
    '.cm-gutters': { display: 'none' },

    // Live preview
    '.cm-md-h': { fontWeight: '600', color: 'var(--text)' },
    '.cm-md-h1': { fontSize: '1.7em', lineHeight: '1.35', paddingTop: '0.4em' },
    '.cm-md-h2': { fontSize: '1.4em', lineHeight: '1.4', paddingTop: '0.3em' },
    '.cm-md-h3': { fontSize: '1.2em' },
    '.cm-md-h4, .cm-md-h5, .cm-md-h6': { fontSize: '1.05em', color: 'var(--text-muted)' },
    '.cm-md-strong': { fontWeight: '650' },
    '.cm-md-em': { fontStyle: 'italic' },
    '.cm-md-strike': { textDecoration: 'line-through', color: 'var(--text-muted)' },
    '.cm-md-code': {
      fontFamily: 'var(--font-mono)',
      fontSize: '0.92em',
      backgroundColor: 'var(--bg-sunken)',
      borderRadius: '4px',
      padding: '1px 4px',
    },
    '.cm-md-link': {
      color: 'var(--accent)',
      textDecoration: 'underline',
      textUnderlineOffset: '2px',
    },
    '.cm-md-quote': {
      borderLeft: '2px solid var(--border-strong)',
      color: 'var(--text-muted)',
      paddingLeft: '14px',
    },
    '.cm-md-tag': {
      color: 'var(--accent)',
      backgroundColor: 'var(--accent-soft)',
      borderRadius: '999px',
      padding: '0 6px',
      fontSize: '0.92em',
    },
    '.cm-md-codeblock': {
      fontFamily: 'var(--font-mono)',
      fontSize: '0.92em',
      backgroundColor: 'var(--bg-sunken)',
    },
    '.cm-md-codeblock-first': {
      borderTopLeftRadius: '6px',
      borderTopRightRadius: '6px',
      paddingTop: '4px',
    },
    '.cm-md-codeblock-last': {
      borderBottomLeftRadius: '6px',
      borderBottomRightRadius: '6px',
      paddingBottom: '4px',
    },
    '.cm-md-task-done': { color: 'var(--text-muted)' },
    '.cm-md-checkbox': {
      marginRight: '6px',
      verticalAlign: 'middle',
      accentColor: 'var(--accent)',
      cursor: 'pointer',
    },
    '.cm-md-hr': { border: 'none', borderTop: '1px solid var(--border-strong)', margin: '10px 0' },
    '.cm-md-image': { maxWidth: '100%', borderRadius: '6px', verticalAlign: 'middle' },
    '.cm-wikilink': {
      color: 'var(--accent)',
      cursor: 'pointer',
      textDecoration: 'underline',
      textDecorationColor: 'var(--accent-soft)',
      textUnderlineOffset: '2px',
    },
    '.cm-wikilink-missing': { color: 'var(--text-muted)', textDecorationStyle: 'dashed' },
    '.cm-wikilink-raw': { color: 'var(--accent)' },

    // Completion list
    '.cm-tooltip': {
      backgroundColor: 'var(--bg-overlay)',
      border: '1px solid var(--border)',
      borderRadius: '8px',
      boxShadow: 'var(--shadow-lg)',
      overflow: 'hidden',
    },
    '.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-sans)', maxHeight: '260px' },
    '.cm-tooltip-autocomplete > ul > li': { padding: '4px 10px', color: 'var(--text)' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: 'var(--bg-active)',
      color: 'var(--text)',
    },
    '.cm-completionDetail': { color: 'var(--text-faint)', marginLeft: '10px', fontStyle: 'normal' },
    '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--accent)' },

    // Search panel
    '.cm-panels': {
      backgroundColor: 'var(--bg-elevated)',
      color: 'var(--text)',
      borderColor: 'var(--border)',
    },
    '.cm-searchMatch': {
      backgroundColor: 'var(--accent-soft)',
      outline: '1px solid var(--accent)',
    },
    '.cm-panel input, .cm-panel button': { fontFamily: 'var(--font-sans)', fontSize: '12px' },
  });
}

/** Colours for the Markdown source (and for code blocks via the language packs). */
export const sourceHighlighting: Extension = syntaxHighlighting(
  HighlightStyle.define([
    { tag: t.heading, color: 'var(--text)', fontWeight: '600' },
    { tag: t.strong, fontWeight: '650' },
    { tag: t.emphasis, fontStyle: 'italic' },
    { tag: t.strikethrough, textDecoration: 'line-through' },
    { tag: [t.link, t.url], color: 'var(--accent)' },
    { tag: t.monospace, fontFamily: 'var(--font-mono)' },
    { tag: [t.processingInstruction, t.contentSeparator, t.meta], color: 'var(--text-faint)' },
    { tag: [t.keyword, t.operatorKeyword], color: 'var(--accent)' },
    { tag: [t.string, t.special(t.string)], color: 'var(--success)' },
    { tag: [t.number, t.bool, t.null], color: 'var(--warning)' },
    { tag: [t.comment, t.quote], color: 'var(--text-muted)', fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.propertyName], color: 'var(--info)' },
    { tag: [t.typeName, t.className], color: 'var(--warning)' },
  ]),
);
