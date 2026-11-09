/**
 * Text normalisation shared by the indexer, the search and the link resolver.
 *
 * FTS5's `unicode61` folds case for Cyrillic but not `ё`/`е` (docs/02-data-model.md), so every
 * text that goes into the index — and every query — passes through `foldYo`.
 */

/** `ё → е`, `Ё → Е`. */
export function foldYo(text: string): string {
  return text.replace(/ё/g, 'е').replace(/Ё/g, 'Е');
}

/** Case-, ё/е- and normalisation-insensitive key for names, aliases and tags. */
export function nameKey(text: string): string {
  return foldYo(text.normalize('NFC')).trim().toLowerCase();
}
