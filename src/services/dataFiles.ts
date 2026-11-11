/**
 * The frontend's view of the Rust data commands (`src-tauri/src/commands/data.rs`): backups,
 * restore, the JSON export file, the data and log folders. Outside the desktop shell (tests, a
 * browser preview) every call is a harmless no-op that reports "not available".
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { z } from 'zod';

export const backupKindSchema = z.enum(['auto', 'manual', 'safety']);
export type BackupKind = z.infer<typeof backupKindSchema>;

export const backupEntrySchema = z.object({
  name: z.string(),
  size: z.number(),
  modified: z.number(),
  kind: backupKindSchema,
});
export type BackupEntry = z.infer<typeof backupEntrySchema>;

export const manifestSchema = z.object({
  format: z.number(),
  app: z.string(),
  appVersion: z.string(),
  schemaVersion: z.number(),
  createdAt: z.string(),
  kind: backupKindSchema,
  includesVault: z.boolean(),
  vaultBuiltin: z.boolean(),
  counts: z.array(z.tuple([z.string(), z.number()])),
});
export type BackupManifest = z.infer<typeof manifestSchema>;

export const restoreReportSchema = z.object({
  manifest: manifestSchema,
  vaultCopy: z.string().nullable(),
});
export type RestoreReport = z.infer<typeof restoreReportSchema>;

export interface DataPaths {
  dataDir: string;
  backupsDir: string;
  logsDir: string;
  appVersion: string;
  schemaVersion: number;
}

/** Error codes the Rust side returns as plain strings. */
export const DATA_ERROR_CODES = [
  'not_a_backup',
  'newer_schema',
  'too_large',
  'backup_folder_missing',
  'nothing_inspected',
] as const;
export type DataErrorCode = (typeof DATA_ERROR_CODES)[number];

export function dataErrorCode(error: unknown): DataErrorCode | null {
  const text = error instanceof Error ? error.message : String(error);
  return DATA_ERROR_CODES.find((code) => text.includes(code)) ?? null;
}

export class DesktopOnlyError extends Error {
  constructor() {
    super('desktop_only');
    this.name = 'DesktopOnlyError';
  }
}

function desktop<T>(run: () => Promise<T>): Promise<T> {
  if (!isTauri()) return Promise.reject(new DesktopOnlyError());
  return run();
}

export const dataFiles = {
  available: (): boolean => isTauri(),

  paths: (folder: string | null): Promise<DataPaths> =>
    desktop(() => invoke<DataPaths>('data_paths', { folder })),

  createBackup: (args: {
    folder: string | null;
    kind: BackupKind;
    includeVault: boolean;
  }): Promise<BackupEntry> =>
    desktop(async () =>
      backupEntrySchema.parse(
        await invoke('backup_create', {
          folder: args.folder,
          kind: args.kind,
          includeVault: args.includeVault,
        }),
      ),
    ),

  listBackups: (folder: string | null): Promise<BackupEntry[]> =>
    desktop(async () => z.array(backupEntrySchema).parse(await invoke('backup_list', { folder }))),

  prune: (folder: string | null, keep: number): Promise<number> =>
    desktop(() => invoke<number>('backup_prune', { folder, keep })),

  exportBackup: (includeVault: boolean): Promise<string | null> =>
    desktop(() => invoke<string | null>('backup_export', { includeVault })),

  pickFolder: (): Promise<string | null> =>
    desktop(() => invoke<string | null>('backup_pick_folder')),

  /** `null` = the dialog was cancelled. */
  inspect: (
    source: { type: 'dialog' } | { type: 'listed'; folder: string | null; name: string },
  ): Promise<BackupManifest | null> =>
    desktop(async () => {
      const raw = await invoke('backup_inspect', { source });
      return raw === null ? null : manifestSchema.parse(raw);
    }),

  /** Makes a safety backup, stages the inspected archive and restarts the app. */
  restore: (folder: string | null): Promise<void> =>
    desktop(() => invoke<undefined>('backup_restore', { folder })),

  takeRestoreReport: async (): Promise<RestoreReport | null> => {
    if (!isTauri()) return null;
    const raw = await invoke('restore_report_take');
    return raw === null ? null : restoreReportSchema.parse(raw);
  },

  saveJson: (defaultName: string, contents: string): Promise<string | null> =>
    desktop(() => invoke<string | null>('export_json_file', { defaultName, contents })),

  pickJson: (): Promise<string | null> => desktop(() => invoke<string | null>('import_json_pick')),

  openDataFolder: (): Promise<void> => desktop(() => invoke<undefined>('data_folder_open')),
  openBackupFolder: (folder: string | null): Promise<void> =>
    desktop(() => invoke<undefined>('backup_folder_open', { folder })),
  openLogsFolder: (): Promise<void> => desktop(() => invoke<undefined>('logs_folder_open')),
  clearLogs: (): Promise<number> => desktop(() => invoke<number>('logs_clear')),
};
