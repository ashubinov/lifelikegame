/**
 * Link resolution and link rewriting (docs/obsidian.md, docs/features/notes-and-graph.md).
 *
 * Resolution follows Obsidian: `[[Name]]` matches a note by file name (case-, ё/е-insensitive),
 * then by frontmatter alias; `[[Folder/Name]]` matches a path suffix; when several notes share a
 * name the one closest to the linking note wins. Markdown links are relative paths.
 */
import { type ParsedLink } from './parse';
import {
  basename,
  dirname,
  isMarkdown,
  pathKey,
  relativePath,
  resolveRelative,
  stripMd,
  titleFromPath,
} from './paths';
import { nameKey } from './text';

export interface ResolverNote {
  id: string;
  path: string;
  title: string;
  aliases: readonly string[];
}

export interface LinkResolver {
  /** The note a link points to, or `null` (missing note, attachment, external). */
  resolve(
    link: Pick<ParsedLink, 'target' | 'markdownStyle'>,
    fromPath: string,
  ): ResolverNote | null;
  byPath(path: string): ResolverNote | undefined;
  /** `true` when exactly one note has this file name. */
  isNameUnique(name: string): boolean;
}

const ATTACHMENT_EXT = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'bmp',
  'avif',
  'ico',
  'pdf',
  'mp3',
  'wav',
  'ogg',
  'm4a',
  'flac',
  'mp4',
  'webm',
  'mov',
  'mkv',
  'zip',
  'csv',
  'json',
  'txt',
  'docx',
  'xlsx',
  'pptx',
]);

/** A target such as `photo.png`: an attachment, not a note. */
export function isAttachmentTarget(target: string): boolean {
  const name = basename(target);
  const dot = name.lastIndexOf('.');
  if (dot < 0) return false;
  return ATTACHMENT_EXT.has(name.slice(dot + 1).toLowerCase());
}

function sharedPrefix(a: string, b: string): number {
  const x = a.split('/').filter(Boolean);
  const y = b.split('/').filter(Boolean);
  let n = 0;
  while (n < x.length && n < y.length && pathKey(x[n] ?? '') === pathKey(y[n] ?? '')) n += 1;
  return n;
}

/** The candidate nearest to the linking note: same folder first, then the shortest path. */
function nearest(candidates: readonly ResolverNote[], fromPath: string): ResolverNote | null {
  let best: ResolverNote | null = null;
  let bestShared = -1;
  const fromDir = dirname(fromPath);
  for (const candidate of candidates) {
    const shared = sharedPrefix(dirname(candidate.path), fromDir);
    const better =
      best === null ||
      shared > bestShared ||
      (shared === bestShared &&
        (candidate.path.length < best.path.length ||
          (candidate.path.length === best.path.length && candidate.path < best.path)));
    if (better) {
      best = candidate;
      bestShared = shared;
    }
  }
  return best;
}

export function createLinkResolver(notes: readonly ResolverNote[]): LinkResolver {
  const byStem = new Map<string, ResolverNote[]>();
  const byAlias = new Map<string, ResolverNote[]>();
  const byPathKey = new Map<string, ResolverNote>();
  const push = (map: Map<string, ResolverNote[]>, key: string, note: ResolverNote): void => {
    const list = map.get(key);
    if (list) list.push(note);
    else map.set(key, [note]);
  };
  for (const note of notes) {
    push(byStem, nameKey(titleFromPath(note.path)), note);
    for (const alias of note.aliases) push(byAlias, nameKey(alias), note);
    byPathKey.set(pathKey(stripMd(note.path)), note);
  }

  const resolveName = (target: string, fromPath: string): ResolverNote | null => {
    const cleaned = stripMd(target.trim());
    if (cleaned === '') return byPathKey.get(pathKey(stripMd(fromPath))) ?? null;
    if (cleaned.includes('/')) {
      const wanted = pathKey(cleaned.replace(/^\/+/, ''));
      const exact = byPathKey.get(wanted);
      if (exact) return exact;
      const suffix = notes.filter((n) => pathKey(stripMd(n.path)).endsWith(`/${wanted}`));
      return nearest(suffix, fromPath);
    }
    const key = nameKey(cleaned);
    return nearest(byStem.get(key) ?? [], fromPath) ?? nearest(byAlias.get(key) ?? [], fromPath);
  };

  return {
    resolve(link, fromPath) {
      if (link.markdownStyle) {
        const abs = resolveRelative(fromPath, link.target);
        if (abs !== null) {
          const hit = byPathKey.get(pathKey(stripMd(abs)));
          if (hit) return hit;
        }
        return isAttachmentTarget(link.target) ? null : resolveName(link.target, fromPath);
      }
      if (isAttachmentTarget(link.target)) return null;
      return resolveName(link.target, fromPath);
    },
    byPath: (path) => byPathKey.get(pathKey(stripMd(path))),
    isNameUnique: (name) => (byStem.get(nameKey(stripMd(name)))?.length ?? 0) === 1,
  };
}

/**
 * The shortest text that still resolves to `note` from anywhere: its name when unique, otherwise
 * the shortest path suffix that is unique. Used when writing `[[…]]` links.
 */
export function shortestLinkTarget(
  note: Pick<ResolverNote, 'path'>,
  all: readonly ResolverNote[],
): string {
  const stem = titleFromPath(note.path);
  const same = all.filter((n) => nameKey(titleFromPath(n.path)) === nameKey(stem));
  if (same.length <= 1) return stem;
  const segments = stripMd(note.path).split('/');
  for (let take = 2; take <= segments.length; take += 1) {
    const suffix = segments.slice(-take).join('/');
    const clashes = same.filter((n) => pathKey(stripMd(n.path)).endsWith(pathKey(suffix)));
    if (clashes.length === 1) return suffix;
  }
  return stripMd(note.path);
}

export interface Retarget {
  /** The note that is being renamed or moved. */
  oldNote: ResolverNote;
  newPath: string;
  /** Resolver of the vault *before* the change. */
  before: LinkResolver;
  /** Every note *after* the change (the renamed note included, at its new path). */
  after: readonly ResolverNote[];
}

export interface RetargetResult {
  content: string;
  changed: number;
}

/**
 * Rewrites the links of `content` (the text of the note at `sourcePath`) that point to the renamed
 * note. Other links, headings and aliases are kept exactly as written. `newSourcePath` is where
 * the linking note lives after the change (it matters for relative Markdown links).
 */
export function retargetLinks(
  content: string,
  links: readonly ParsedLink[],
  sourcePath: string,
  change: Retarget,
  newSourcePath: string = sourcePath,
): RetargetResult {
  const newNote: ResolverNote = {
    ...change.oldNote,
    path: change.newPath,
    title: titleFromPath(change.newPath),
  };
  const newName = shortestLinkTarget(newNote, change.after);
  const edits: { start: number; end: number; text: string }[] = [];

  for (const link of links) {
    if (link.start < 0) continue;
    const hit = change.before.resolve(link, sourcePath);
    if (hit?.id !== change.oldNote.id) continue;
    if (link.markdownStyle) {
      const relative = relativePath(newSourcePath, change.newPath);
      const keepExt = link.raw.toLowerCase().split('#')[0]?.endsWith('.md') ?? true;
      const urlPath = (keepExt ? relative : stripMd(relative))
        .split('/')
        .map((part) => encodeURIComponent(part).replace(/%2E/g, '.'))
        .join('/');
      const url = link.heading ? `${urlPath}#${encodeURIComponent(link.heading)}` : urlPath;
      const text = `${link.embed ? '!' : ''}[${link.alias ?? ''}](${url})`;
      edits.push({ start: link.start, end: link.end, text });
      continue;
    }
    // [[wikilink]]: keep the style the author used (a bare name stays a bare name when unique).
    const wrotePath = link.target.includes('/');
    const oldStem = titleFromPath(change.oldNote.path);
    const nameChanged = nameKey(oldStem) !== nameKey(titleFromPath(change.newPath));
    let target: string;
    if (wrotePath) {
      target = stripMd(change.newPath);
    } else if (
      !nameChanged &&
      change.after.filter((n) => nameKey(titleFromPath(n.path)) === nameKey(oldStem)).length <= 1
    ) {
      continue;
    } else if (link.target !== '' && nameKey(link.target) !== nameKey(oldStem)) {
      continue; // the link used an alias: it still works
    } else {
      target = newName;
    }
    const heading = link.heading ? `#${link.heading}` : '';
    const alias = link.alias ? `|${link.alias}` : '';
    edits.push({
      start: link.start,
      end: link.end,
      text: `${link.embed ? '!' : ''}[[${target}${heading}${alias}]]`,
    });
  }

  if (edits.length === 0) return { content, changed: 0 };
  let out = content;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  }
  return { content: out, changed: edits.length };
}

/** `[[Name]]` text (without brackets) for a note path, e.g. when a mirror links to a skill. */
export function wikilinkFor(
  note: Pick<ResolverNote, 'path'>,
  all: readonly ResolverNote[],
  alias?: string,
): string {
  const target = shortestLinkTarget(note, all);
  return alias && alias !== target ? `[[${target}|${alias}]]` : `[[${target}]]`;
}

export { isMarkdown };
