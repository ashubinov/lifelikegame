/**
 * TypeScript twin of the path rules in `src-tauri/src/vault.rs` (`normalize_rel`, `is_writable`).
 * Rust is the real enforcer; this copy lets the in-memory and Node test file systems, and the UI
 * (to show a note as read-only), apply the same rules.
 */
import { VaultError } from './vaultFs';

const RESERVED = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`),
]);

function segmentOk(segment: string): boolean {
  if (segment === '' || segment === '.' || segment === '..') return false;
  if (segment.endsWith('.') || segment.endsWith(' ')) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f<>:"|?*\\]/.test(segment)) return false;
  return !RESERVED.has((segment.split('.')[0] ?? segment).toUpperCase());
}

export function normalizeRel(raw: string, allowRoot = false): string {
  const unified = raw.replace(/\\/g, '/');
  const trimmed = unified.replace(/^\/+|\/+$/g, '');
  if (unified.startsWith('/')) throw new VaultError('invalid_path', `invalid_path: ${raw}`);
  if (trimmed === '') {
    if (allowRoot) return '';
    throw new VaultError('invalid_path', `invalid_path: ${raw}`);
  }
  if (trimmed.length > 1024 || !trimmed.split('/').every(segmentOk)) {
    throw new VaultError('invalid_path', `invalid_path: ${raw}`);
  }
  return trimmed;
}

export function isWritable(rel: string, writePrefix: string): boolean {
  if (writePrefix === '') return true;
  const r = rel.toLowerCase();
  const p = writePrefix.toLowerCase();
  return r === p || r.startsWith(`${p}/`);
}

const IGNORED_DIRS = new Set(['.obsidian', '.trash', '.git', 'node_modules']);
const TEMP_MARKER = '.llg-tmp';

export function isHiddenName(name: string): boolean {
  return name.startsWith('.') || name.includes(TEMP_MARKER);
}

/** Paths the scanner and watcher skip: dot-folders, `.obsidian`, `.trash`, temp files. */
export function isIgnoredPath(rel: string): boolean {
  return rel.split('/').some((segment) => IGNORED_DIRS.has(segment) || isHiddenName(segment));
}
