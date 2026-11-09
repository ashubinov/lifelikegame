/**
 * Pure parsing of one Markdown note: frontmatter, links, tags, headings, word count.
 * Runs in the indexer worker for big scans and on the main thread for single saves.
 *
 * Code (fenced and inline) and HTML comments are masked first, so a `[[link]]` or `#tag` inside
 * them is not picked up. Masking keeps every character offset, so link positions refer to the
 * original text.
 */
import {
  readAliases,
  readFrontmatterTags,
  splitFrontmatter,
  type Frontmatter,
} from './frontmatter';
import { foldYo } from './text';
import { titleFromPath } from './paths';

export type LinkKind = 'wikilink' | 'markdown' | 'embed';

export interface ParsedLink {
  kind: LinkKind;
  /** Exactly as written between the brackets / parentheses (`Page#Heading|alias`). */
  raw: string;
  /** The note part: no heading, no alias, no `.md`. */
  target: string;
  heading: string | null;
  alias: string | null;
  /** `true` for the `![[…]]` and `![](…)` forms. */
  embed: boolean;
  /** `true` when written as `[text](url)` rather than `[[…]]`. */
  markdownStyle: boolean;
  /** Offsets of the whole match in the original text. */
  start: number;
  end: number;
}

export interface Heading {
  level: number;
  text: string;
  /** 1-based line number in the original text. */
  line: number;
}

export interface ParsedNote {
  title: string;
  frontmatter: Frontmatter;
  aliases: string[];
  links: ParsedLink[];
  tags: string[];
  headings: Heading[];
  wordCount: number;
  /** Text for the full-text index: the body with ё folded to е, capped in size. */
  searchBody: string;
  /** Offset where the body starts (after the frontmatter). */
  bodyStart: number;
  llgId: string | null;
  llgType: string | null;
}

const MAX_SEARCH_CHARS = 200_000;

/** Replaces `text` with spaces, keeping line breaks. */
function blank(text: string): string {
  return text.replace(/[^\r\n]/g, ' ');
}

/** Masks fenced code, inline code and HTML comments; offsets are preserved. */
export function maskCode(text: string): string {
  const lines = text.split('\n');
  let fence: { char: string; length: number } | null = null;
  const out = lines.map((line) => {
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      const marker = close?.[1];
      if (marker?.startsWith(fence.char) && marker.length >= fence.length) {
        fence = null;
      }
      return blank(line);
    }
    if (open?.[1]) {
      fence = { char: open[1][0] ?? '`', length: open[1].length };
      return blank(line);
    }
    return line.replace(/(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g, (m) => blank(m));
  });
  return out.join('\n').replace(/<!--[\s\S]*?-->/g, (m) => blank(m));
}

const WIKILINK = /(!?)\[\[([^[\]\n]+?)\]\]/g;
const MD_LINK = /(!?)\[([^\]\n]*)\]\(\s*(<[^>\n]+>|[^)\n]+?)\s*\)/g;

export function splitWikilink(inner: string): {
  target: string;
  heading: string | null;
  alias: string | null;
} {
  const cleaned = inner.replace(/\\\|/g, '|');
  const pipe = cleaned.indexOf('|');
  const left = pipe < 0 ? cleaned : cleaned.slice(0, pipe);
  const alias = pipe < 0 ? null : cleaned.slice(pipe + 1).trim() || null;
  const hash = left.indexOf('#');
  const targetPart = hash < 0 ? left : left.slice(0, hash);
  const heading = hash < 0 ? null : left.slice(hash + 1).trim() || null;
  return { target: stripNoteExt(targetPart.trim()), heading, alias };
}

function stripNoteExt(target: string): string {
  return target.toLowerCase().endsWith('.md') ? target.slice(0, -3) : target;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * The note part of a link as stored in `note_links.target_raw`: `Page#Heading|alias` for wikilinks
 * and embeds, the URL for Markdown links. Used to re-resolve links without re-reading the file.
 */
export function targetOfRaw(kind: string, raw: string): { target: string; markdownStyle: boolean } {
  if (kind === 'markdown') {
    const hash = raw.indexOf('#');
    const pathPart = safeDecode(hash < 0 ? raw : raw.slice(0, hash));
    return { target: stripNoteExt(pathPart), markdownStyle: true };
  }
  return { target: splitWikilink(raw).target, markdownStyle: false };
}

/** All internal links of `text`, in document order. Never throws. */
export function parseLinks(text: string): ParsedLink[] {
  const masked = maskCode(text);
  const links: ParsedLink[] = [];

  for (const match of masked.matchAll(WIKILINK)) {
    const inner = match[2] ?? '';
    const parts = splitWikilink(inner);
    if (parts.target === '' && parts.heading === null) continue;
    links.push({
      kind: match[1] ? 'embed' : 'wikilink',
      raw: inner.replace(/\\\|/g, '|'),
      ...parts,
      embed: match[1] === '!',
      markdownStyle: false,
      start: match.index,
      end: match.index + match[0].length,
    });
  }

  for (const match of masked.matchAll(MD_LINK)) {
    let url = (match[3] ?? '').trim();
    if (url.startsWith('<') && url.endsWith('>')) url = url.slice(1, -1);
    else url = url.replace(/\s+["'][^"']*["']$/, '');
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('#') || url === '') continue;
    const hash = url.indexOf('#');
    const pathPart = safeDecode(hash < 0 ? url : url.slice(0, hash));
    const heading = hash < 0 ? null : safeDecode(url.slice(hash + 1)) || null;
    const lastSegment = pathPart.slice(pathPart.lastIndexOf('/') + 1);
    const hasExtension = lastSegment.includes('.');
    const isNote = pathPart.toLowerCase().endsWith('.md') || !hasExtension;
    const embed = match[1] === '!';
    if (!isNote && !embed) continue;
    links.push({
      kind: embed ? 'embed' : 'markdown',
      raw: url,
      target: isNote ? stripNoteExt(pathPart) : pathPart,
      heading,
      alias: (match[2] ?? '') || null,
      embed,
      markdownStyle: true,
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return links.sort((a, b) => a.start - b.start);
}

const TAG = /(^|[\s([{,;>])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;

/** Inline `#tags` of the body (code, links and URLs excluded), without the `#`. */
export function parseInlineTags(text: string): string[] {
  const masked = maskCode(text)
    .replace(WIKILINK, (m) => blank(m))
    .replace(MD_LINK, (m) => blank(m))
    .replace(/https?:\/\/\S+/g, (m) => blank(m));
  const out: string[] = [];
  for (const match of masked.matchAll(TAG)) {
    const tag = (match[2] ?? '').replace(/\/+$/, '');
    if (tag !== '') out.push(tag);
  }
  return out;
}

export function parseHeadings(text: string): Heading[] {
  const masked = maskCode(text);
  const original = text.split('\n');
  const headings: Heading[] = [];
  masked.split('\n').forEach((line, index) => {
    const match = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line);
    if (!match) return;
    const raw = (original[index] ?? line).replace(/^ {0,3}#{1,6}[ \t]+/, '');
    const textOnly = raw
      .replace(/[ \t]*#*[ \t]*$/, '')
      .replace(/[*_`~]/g, '')
      .trim();
    if (textOnly !== '')
      headings.push({ level: match[1]?.length ?? 1, text: textOnly, line: index + 1 });
  });
  return headings;
}

export function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu)?.length ?? 0;
}

function dedupeTags(tags: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const tag of tags) {
    const key = tag.toLowerCase();
    if (!seen.has(key)) seen.set(key, tag);
  }
  return [...seen.values()];
}

export function parseNote(path: string, content: string): ParsedNote {
  const split = splitFrontmatter(content);
  const body = split.body;
  const frontmatter = split.data;
  const links = parseLinks(content).filter((link) => link.start >= split.bodyStart);
  // Frontmatter values like `skills: ["[[Ownership]]"]` are links too (Obsidian Properties).
  const frontmatterLinks =
    split.raw === null
      ? []
      : parseLinks(split.raw).map((link) => ({
          ...link,
          start: link.start,
          end: link.end,
        }));
  const tags = dedupeTags([...readFrontmatterTags(frontmatter), ...parseInlineTags(body)]);
  const llgId = typeof frontmatter.llg_id === 'string' ? frontmatter.llg_id : null;
  const llgType = typeof frontmatter.llg_type === 'string' ? frontmatter.llg_type : null;
  return {
    title: titleFromPath(path),
    frontmatter,
    aliases: readAliases(frontmatter),
    links: [...frontmatterLinks.map((l) => ({ ...l, start: -1, end: -1 })), ...links],
    tags,
    headings: parseHeadings(content).filter(
      (h) => h.line > countLines(content.slice(0, split.bodyStart)),
    ),
    wordCount: countWords(body),
    searchBody: foldYo(body).slice(0, MAX_SEARCH_CHARS),
    bodyStart: split.bodyStart,
    llgId,
    llgType,
  };
}

function countLines(text: string): number {
  if (text === '') return 0;
  let n = 0;
  for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) === 10) n += 1;
  return n;
}
