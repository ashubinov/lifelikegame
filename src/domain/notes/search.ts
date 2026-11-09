/**
 * Full-text search helpers (docs/features/notes-and-graph.md "Search").
 *
 * The FTS5 table is filled with ё-folded text, so queries are folded the same way.
 */
import { foldYo } from './text';

const MAX_TOKENS = 12;
const MAX_TOKEN_LENGTH = 64;

/**
 * An FTS5 MATCH expression for what the user typed: every word becomes a prefix term, words in
 * double quotes stay a phrase, all terms must match. `null` when there is nothing to search for.
 */
export function buildFtsQuery(input: string): string | null {
  const folded = foldYo(input).toLowerCase();
  const terms: string[] = [];
  const withoutPhrases = folded.replace(/"([^"]+)"/g, (_, phrase: string) => {
    const words = phrase.match(/[\p{L}\p{N}_]+/gu) ?? [];
    if (words.length > 0)
      terms.push(`"${words.map((w) => w.slice(0, MAX_TOKEN_LENGTH)).join(' ')}"`);
    return ' ';
  });
  for (const word of withoutPhrases.match(/[\p{L}\p{N}_]+/gu) ?? []) {
    terms.push(`"${word.slice(0, MAX_TOKEN_LENGTH)}"*`);
  }
  if (terms.length === 0) return null;
  return terms.slice(0, MAX_TOKENS).join(' ');
}

/** Splits an FTS snippet into plain and highlighted parts (`<mark>…</mark>`, no HTML otherwise). */
export function splitSnippet(snippet: string): { text: string; match: boolean }[] {
  const out: { text: string; match: boolean }[] = [];
  const re = /<mark>([\s\S]*?)<\/mark>/g;
  let last = 0;
  for (const m of snippet.matchAll(re)) {
    if (m.index > last) out.push({ text: snippet.slice(last, m.index), match: false });
    out.push({ text: m[1] ?? '', match: true });
    last = m.index + m[0].length;
  }
  if (last < snippet.length) out.push({ text: snippet.slice(last), match: false });
  return out;
}
