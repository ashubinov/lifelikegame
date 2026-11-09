/**
 * Folder layout of the vault (docs/obsidian.md "Folder structure inside the app folder").
 * Every folder name comes from settings and is relative to the app folder; the app folder itself
 * is `''` for the built-in vault (the whole vault belongs to the app).
 */
import { joinPath, sanitizeFolder } from '@/domain/notes/paths';
import type { Settings } from '@/domain/settings/schema';

export interface VaultFolders {
  /** The app folder (`''` = vault root). */
  app: string;
  goals: string;
  skills: string;
  notes: string;
  templates: string;
  daily: string;
  attachments: string;
}

export function vaultFolders(settings: Settings, appPrefix: string): VaultFolders {
  const under = (name: string): string => joinPath(appPrefix, sanitizeFolder(name));
  return {
    app: appPrefix,
    goals: under(settings['vault.goals_folder']),
    skills: under(settings['vault.skills_folder']),
    notes: under(settings['vault.notes_folder']),
    templates: under(settings['vault.templates_folder']),
    daily: under(settings['vault.daily_folder']),
    attachments: under(settings['vault.attachments_folder']),
  };
}

/** Folders created when a vault is opened. */
export function foldersToCreate(folders: VaultFolders): string[] {
  const list = [
    folders.goals,
    folders.skills,
    folders.notes,
    folders.templates,
    folders.daily,
    folders.attachments,
  ];
  return [...new Set(list)];
}

/** Settings → `vault.ignore` entries are simple globs: `*` inside a segment, `**` across them. */
export function compileIgnore(patterns: readonly string[]): (path: string) => boolean {
  const regexes = patterns
    .map((p) => p.trim().replace(/^\/+|\/+$/g, ''))
    .filter((p) => p !== '')
    .map((pattern) => {
      const source = pattern
        .split('**')
        .map((part) => part.split('*').map(escapeRegex).join('[^/]*'))
        .join('.*');
      return new RegExp(`(^|/)${source}(/|$)`, 'i');
    });
  return (path) => regexes.some((re) => re.test(path));
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
