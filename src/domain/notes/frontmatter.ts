/**
 * YAML frontmatter of a note: split, parse, edit and serialise. The note body is never touched.
 */
import { parse, stringify } from 'yaml';

export type Frontmatter = Record<string, unknown>;

export interface SplitNote {
  /** The YAML between the `---` fences, or `null` when the note has none. */
  raw: string | null;
  data: Frontmatter;
  /** The YAML did not parse; `data` is empty and the text must be kept as it is. */
  invalid: boolean;
  /** Everything after the closing fence (and its line break). */
  body: string;
  /** Offset in the original text where `body` starts (0 when there is no frontmatter). */
  bodyStart: number;
}

const BOM = String.fromCharCode(0xfeff);
const FENCE = new RegExp(String.raw`^${BOM}?---[ \t]*\r?\n`);

export function splitFrontmatter(text: string): SplitNote {
  const open = FENCE.exec(text);
  if (!open) return { raw: null, data: {}, invalid: false, body: text, bodyStart: 0 };
  const start = open[0].length;
  const close = /^(---|\.\.\.)[ \t]*(\r?\n|$)/m;
  const rest = text.slice(start);
  const match = close.exec(rest);
  if (!match) return { raw: null, data: {}, invalid: false, body: text, bodyStart: 0 };
  const raw = rest.slice(0, match.index).replace(/\r?\n$/, '');
  const bodyStart = start + match.index + match[0].length;
  let data: Frontmatter = {};
  let invalid = false;
  try {
    const parsed: unknown = parse(raw, { schema: 'core' });
    if (parsed === null || parsed === undefined) data = {};
    else if (typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Frontmatter;
    else invalid = true;
  } catch {
    invalid = true;
  }
  return { raw, data, invalid, body: text.slice(bodyStart), bodyStart };
}

export function stringifyFrontmatter(data: Frontmatter): string {
  if (Object.keys(data).length === 0) return '';
  const yaml = stringify(data, { lineWidth: 0, schema: 'core' }).trimEnd();
  return `---\n${yaml}\n---\n`;
}

/** Re-assembles a note from new frontmatter data and an unchanged body. */
export function joinNote(data: Frontmatter, body: string): string {
  return `${stringifyFrontmatter(data)}${body}`;
}

/**
 * Sets (or with `undefined`, removes) keys in a note's frontmatter, leaving the body as is.
 * A note with invalid YAML is returned unchanged.
 */
export function patchFrontmatter(text: string, patch: Frontmatter): string {
  const split = splitFrontmatter(text);
  if (split.invalid) return text;
  const data: Frontmatter = Object.fromEntries(
    Object.entries({ ...split.data, ...patch }).filter(([, value]) => value !== undefined),
  );
  const head = stringifyFrontmatter(data);
  const body = split.raw === null ? text : split.body;
  return head === '' ? body : `${head}${body}`;
}

/** The note's `aliases` (also accepts the singular `alias`, a string or a list). */
export function readAliases(data: Frontmatter): string[] {
  const out: string[] = [];
  for (const key of ['aliases', 'alias']) {
    const value = data[key];
    if (typeof value === 'string') out.push(...value.split(',').map((s) => s.trim()));
    else if (Array.isArray(value)) {
      for (const item of value) if (typeof item === 'string') out.push(item.trim());
    }
  }
  return [...new Set(out.filter((alias) => alias !== ''))];
}

/** Frontmatter `tags` (a list or a comma/space separated string), without the `#`. */
export function readFrontmatterTags(data: Frontmatter): string[] {
  const value = data.tags ?? data.tag;
  const items: string[] = [];
  if (typeof value === 'string') items.push(...value.split(/[\s,]+/));
  else if (Array.isArray(value)) {
    for (const item of value) if (typeof item === 'string') items.push(item);
  }
  return items.map((tag) => tag.trim().replace(/^#/, '')).filter((tag) => tag !== '');
}
