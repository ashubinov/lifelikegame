/**
 * Vault path helpers. Paths are relative to the vault root and use forward slashes
 * (docs/02-data-model.md `notes.path`). Windows is case-insensitive, so comparisons use keys.
 */
import { nameKey } from './text';

export const MD_EXT = '.md';
export const MAX_FILE_NAME = 120;

const RESERVED = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`),
]);

export function isMarkdown(path: string): boolean {
  return path.toLowerCase().endsWith(MD_EXT);
}

export function basename(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? path : path.slice(index + 1);
}

export function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? '' : path.slice(0, index);
}

export function stripMd(name: string): string {
  return isMarkdown(name) ? name.slice(0, -MD_EXT.length) : name;
}

/** File name without the `.md` extension: the note's title. */
export function titleFromPath(path: string): string {
  return stripMd(basename(path));
}

export function joinPath(...parts: readonly string[]): string {
  return parts
    .flatMap((part) => part.split('/'))
    .filter((segment) => segment !== '')
    .join('/');
}

/** Case-insensitive identity of a path (NTFS). */
export function pathKey(path: string): string {
  return path.normalize('NFC').toLowerCase();
}

/** `true` when `path` is `folder` itself or lies inside it. An empty folder contains everything. */
export function isInside(path: string, folder: string): boolean {
  if (folder === '') return true;
  const p = pathKey(path);
  const f = pathKey(folder);
  return p === f || p.startsWith(`${f}/`);
}

/** Replaces the part of `path` that is `from` with `to` (used when a folder is renamed). */
export function replacePrefix(path: string, from: string, to: string): string {
  if (!isInside(path, from)) return path;
  const rest = path.slice(from.length);
  return to === '' ? rest.replace(/^\//, '') : `${to}${rest}`;
}

/**
 * Makes a title usable as a Windows file name: strips `<>:"/\|?*` and control characters,
 * trailing dots and spaces, avoids device names and caps the length (docs/obsidian.md).
 */
export function sanitizeFileName(title: string, fallback = 'Untitled'): string {
  let name = title
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  name = name.replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (name.length > MAX_FILE_NAME) name = name.slice(0, MAX_FILE_NAME).replace(/[. ]+$/, '');
  if (name === '') return fallback;
  if (RESERVED.has(name.split('.')[0]?.toUpperCase() ?? '')) name = `${name}_`;
  return name;
}

/** Sanitises every segment of a folder path such as `Skills/Языки`. */
export function sanitizeFolder(folder: string): string {
  return folder
    .split('/')
    .map((segment) => sanitizeFileName(segment, ''))
    .filter((segment) => segment !== '')
    .join('/');
}

/**
 * `desired` if free, otherwise `name (2).md`, `name (3).md`, … `exists` decides what is taken.
 * `ignore` is a path that is allowed to equal the result (the file being renamed itself).
 */
export function uniquePath(
  desired: string,
  exists: (path: string) => boolean,
  ignore?: string,
): string {
  const taken = (path: string): boolean =>
    exists(path) && (ignore === undefined || pathKey(path) !== pathKey(ignore));
  if (!taken(desired)) return desired;
  const dir = dirname(desired);
  const name = basename(desired);
  const ext = isMarkdown(desired) ? MD_EXT : (/\.[A-Za-z0-9]{1,8}$/.exec(name)?.[0] ?? '');
  const stem = ext ? name.slice(0, -ext.length) : name;
  for (let n = 2; n < 10_000; n += 1) {
    const candidate = joinPath(dir, `${stem} (${n})${ext}`);
    if (!taken(candidate)) return candidate;
  }
  throw new Error(`No free file name for ${desired}`);
}

/** Same key for names that differ only in case, ё/е or Unicode form. */
export function stemKey(path: string): string {
  return nameKey(titleFromPath(path));
}

/** Relative path from the folder of `fromPath` to `toPath` (for Markdown links). */
export function relativePath(fromPath: string, toPath: string): string {
  const from = dirname(fromPath).split('/').filter(Boolean);
  const to = toPath.split('/');
  let common = 0;
  while (
    common < from.length &&
    common < to.length - 1 &&
    pathKey(from[common] ?? '') === pathKey(to[common] ?? '')
  ) {
    common += 1;
  }
  const up = from.slice(common).map(() => '..');
  return [...up, ...to.slice(common)].join('/');
}

/** Resolves `target` (possibly with `./` and `../`) against the folder of `fromPath`. */
export function resolveRelative(fromPath: string, target: string): string | null {
  const parts = target.startsWith('/') ? [] : dirname(fromPath).split('/').filter(Boolean);
  for (const segment of target.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join('/');
}
