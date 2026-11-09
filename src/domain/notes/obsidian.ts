/**
 * `obsidian://` links (docs/obsidian.md "Opening in Obsidian").
 */
import { stripMd } from './paths';

/** `obsidian://open?vault=<name>&file=<path without .md>`, URL-encoded. */
export function obsidianNoteUri(vaultName: string, path: string): string {
  return `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodeURIComponent(stripMd(path))}`;
}

/** Opens the vault itself (no file). */
export function obsidianVaultUri(vaultName: string): string {
  return `obsidian://open?vault=${encodeURIComponent(vaultName)}`;
}

export function isWebUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}
