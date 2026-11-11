/**
 * Settings → Data (docs/features/settings.md "Data"): the JSON export / import, backups (manual
 * and automatic), restore, and the trash. The heavy lifting is in `dataRepo` (SQL) and the Rust
 * commands (`dataFiles`); this module sequences them and talks to the rest of the app through the
 * bus.
 */
import { getRepos } from '@/db/instance';
import type { TrashItem, TrashType } from '@/db/repositories/dataRepo';

export type { TrashItem, TrashType };
import {
  buildExportFile,
  exportFileName,
  isBackupDue,
  parseExportFile,
  previewCounts,
  type ExportFile,
  type PreviewTable,
} from '@/domain/data/exportFile';
import { useSettingsStore } from '@/features/settings/store';
import { bus } from '@/services/bus';
import { systemClock } from '@/services/clock';
import { dataFiles, type BackupEntry } from '@/services/dataFiles';
import { logger } from '@/services/logger';

const settings = () => useSettingsStore.getState().settings;
const backupFolder = (): string | null => settings()['backup.folder'];

async function appVersion(): Promise<{ appVersion: string; schemaVersion: number }> {
  const schemaVersion = await getRepos().data.schemaVersion();
  if (!dataFiles.available()) return { appVersion: 'dev', schemaVersion };
  const paths = await dataFiles.paths(null);
  return { appVersion: paths.appVersion, schemaVersion: Math.max(schemaVersion, 0) };
}

function localDate(now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Writes the JSON export through the save dialog. Returns the saved path (null = cancelled). */
export async function exportJson(): Promise<string | null> {
  const repos = getRepos();
  const versions = await appVersion();
  const now = systemClock.now();
  const file = buildExportFile({
    ...versions,
    exportedAt: now.toISOString(),
    tables: await repos.data.dump(),
  });
  return dataFiles.saveJson(exportFileName(localDate(now)), JSON.stringify(file, null, 1));
}

export type ImportPreview =
  | { ok: true; file: ExportFile; counts: Record<PreviewTable, number> }
  | { ok: false; reason: 'not_json' | 'not_an_export' | 'newer_schema' };

/** Picks a JSON export and validates it. `null` = the dialog was cancelled. */
export async function pickImport(): Promise<ImportPreview | null> {
  const text = await dataFiles.pickJson();
  if (text === null) return null;
  const parsed = parseExportFile(text, await getRepos().data.schemaVersion());
  if (!parsed.ok) return parsed;
  return { ok: true, file: parsed.file, counts: previewCounts(parsed.file.tables) };
}

/**
 * Replaces all data with the file's after a safety backup. The caller reloads the window
 * afterwards, so every store and cache starts from the new data.
 */
export async function applyImport(file: ExportFile): Promise<void> {
  if (dataFiles.available()) {
    await dataFiles.createBackup({ folder: backupFolder(), kind: 'safety', includeVault: false });
  }
  await getRepos().data.replaceAll(file.tables);
  logger.info('data replaced from a JSON export', { exportedAt: file.exportedAt });
}

export async function backupNow(includeVault: boolean): Promise<BackupEntry> {
  const entry = await dataFiles.createBackup({
    folder: backupFolder(),
    kind: 'manual',
    includeVault,
  });
  bus.emit({ type: 'data.backup_created', name: entry.name });
  return entry;
}

/**
 * Makes an automatic backup when one is due, then keeps only the newest `backup.keep`. Returns
 * the new backup, or null when none was due.
 */
export async function runAutoBackupIfDue(): Promise<BackupEntry | null> {
  if (!dataFiles.available()) return null;
  const current = settings();
  const folder = backupFolder();
  const existing = await dataFiles.listBackups(folder);
  const lastAuto = existing.find((entry) => entry.kind === 'auto');
  const due = isBackupDue({
    enabled: current['backup.enabled'],
    intervalHours: current['backup.interval_hours'],
    lastAutoBackupMs: lastAuto?.modified ?? null,
    nowMs: systemClock.now().getTime(),
  });
  if (!due) return null;
  const entry = await dataFiles.createBackup({ folder, kind: 'auto', includeVault: false });
  await dataFiles.prune(folder, current['backup.keep']);
  bus.emit({ type: 'data.backup_created', name: entry.name });
  return entry;
}

// ---- Trash -----------------------------------------------------------------------------------

function announceRestore(item: Pick<TrashItem, 'type' | 'id'>): void {
  switch (item.type) {
    case 'task':
      bus.emit({ type: 'task.restored', taskId: item.id });
      break;
    case 'goal':
      bus.emit({ type: 'goal.restored', goalId: item.id });
      break;
    case 'habit':
      bus.emit({ type: 'habit.restored', habitId: item.id });
      break;
    case 'skill_tree':
    case 'skill':
      bus.emit({ type: 'skills.changed', treeId: null });
      break;
    case 'achievement':
      bus.emit({ type: 'achievements.changed' });
      break;
    case 'milestone':
      // The milestone's goal id is not needed: every goal query is refreshed.
      bus.emit({ type: 'data.changed' });
      break;
  }
}

export function listTrash(): Promise<TrashItem[]> {
  return getRepos().data.listTrash();
}

export async function restoreFromTrash(type: TrashType, id: string): Promise<boolean> {
  const restored = await getRepos().data.restore(type, id);
  if (restored) announceRestore({ type, id });
  return restored;
}

export async function purgeFromTrash(type: TrashType, id: string): Promise<boolean> {
  const purged = await getRepos().data.purge(type, id);
  if (purged) bus.emit({ type: 'data.changed' });
  return purged;
}

export async function emptyTrash(): Promise<number> {
  const repos = getRepos();
  const items = await repos.data.listTrash();
  let count = 0;
  for (const item of items) if (await repos.data.purge(item.type, item.id)) count += 1;
  if (count > 0) bus.emit({ type: 'data.changed' });
  return count;
}

/** Purges what has been in the trash longer than `trash.auto_purge_days`. */
export async function autoPurgeTrash(): Promise<number> {
  const count = await getRepos().data.purgeOlderThan(settings()['trash.auto_purge_days']);
  if (count > 0) {
    logger.info(`purged ${String(count)} item(s) from the trash`);
    bus.emit({ type: 'data.changed' });
  }
  return count;
}
