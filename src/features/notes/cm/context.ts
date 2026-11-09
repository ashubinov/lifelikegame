/**
 * What the editor extensions need to know about the note being edited. The React side builds one
 * `NoteContext` per open note; the extensions read it through a facet, so they never import the
 * vault, the database or React.
 */
import { Facet, StateEffect } from '@codemirror/state';
import type { LinkTarget } from '../service';

export type LinkState = 'exists' | 'missing';

export interface NoteContext {
  path: string;
  readOnly: boolean;
  /** Whether `[[target]]` leads to a note (styles missing links differently). */
  resolveLink(target: string): LinkState;
  /** Notes, aliases and mirror notes offered after `[[`. */
  linkTargets(): LinkTarget[];
  /** Headings of the note a link points to, for `[[Note#` completion. */
  headingsFor(target: string): Promise<string[]>;
  tags(): string[];
  /** Ctrl+click on a wikilink. */
  openLink(target: string, heading: string | null): void;
  /** An object URL for an embedded attachment, or `null` when it does not exist. */
  loadImage(name: string): Promise<string | null>;
  /** Stores a pasted or dropped image and returns the name to embed (`null` = refused). */
  saveImage(file: File): Promise<string | null>;
  /** Translated label of a link target kind (the badge in the completion list). */
  kindLabel(kind: LinkTarget['kind']): string;
}

export const noteContextFacet = Facet.define<NoteContext, NoteContext | null>({
  combine: (values) => values[0] ?? null,
});

/** Dispatch to redraw decorations that depend on the index (missing links, images). */
export const refreshEffect = StateEffect.define();
