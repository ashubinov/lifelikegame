/**
 * The JSON export of everything (docs/features/settings.md "Data"): a versioned envelope around
 * the rows of every table. It is meant for portability and for reading by other tools; the `.zip`
 * backup (database file + assets) is the faithful copy.
 */
import { z } from 'zod';

export const EXPORT_FORMAT = 'lifelikegame-export';
export const EXPORT_VERSION = 1;

const tableRowsSchema = z.record(z.string(), z.array(z.record(z.string(), z.unknown())));

export const exportFileSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(EXPORT_VERSION),
  appVersion: z.string(),
  /** The newest database migration of the exporting app. */
  schemaVersion: z.number().int().min(0),
  exportedAt: z.string(),
  tables: tableRowsSchema,
});

export type ExportFile = z.infer<typeof exportFileSchema>;

export function buildExportFile(args: {
  appVersion: string;
  schemaVersion: number;
  exportedAt: string;
  tables: ExportFile['tables'];
}): ExportFile {
  return { format: EXPORT_FORMAT, version: EXPORT_VERSION, ...args };
}

export type ParseResult =
  | { ok: true; file: ExportFile }
  | { ok: false; reason: 'not_json' | 'not_an_export' | 'newer_schema' };

/** Validates an export file's text against the running app's schema version. */
export function parseExportFile(text: string, currentSchema: number): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'not_json' };
  }
  const parsed = exportFileSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'not_an_export' };
  if (currentSchema > 0 && parsed.data.schemaVersion > currentSchema) {
    return { ok: false, reason: 'newer_schema' };
  }
  return { ok: true, file: parsed.data };
}

/** The tables shown in the import preview, in this order. */
export const PREVIEW_TABLES = [
  'goals',
  'tasks',
  'habits',
  'skills',
  'achievements',
  'notes',
  'reviews',
  'xp_events',
] as const;

export type PreviewTable = (typeof PREVIEW_TABLES)[number];

/** Row counts for the preview (soft-deleted rows included: they come back into the trash). */
export function previewCounts(
  tables: ExportFile['tables'] | readonly (readonly [string, number])[],
): Record<PreviewTable, number> {
  const lookup = new Map<string, number>(
    Array.isArray(tables)
      ? (tables as readonly (readonly [string, number])[]).map(([name, count]) => [name, count])
      : Object.entries(tables as ExportFile['tables']).map(([name, rows]) => [name, rows.length]),
  );
  return Object.fromEntries(PREVIEW_TABLES.map((name) => [name, lookup.get(name) ?? 0])) as Record<
    PreviewTable,
    number
  >;
}

/** `lifelikegame-export-2026-11-11.json`. */
export function exportFileName(date: string): string {
  return `lifelikegame-export-${date}.json`;
}

/**
 * When the next automatic backup is due: `interval` hours after the newest automatic one, or now
 * when there is none.
 */
export function isBackupDue(args: {
  enabled: boolean;
  intervalHours: number;
  lastAutoBackupMs: number | null;
  nowMs: number;
}): boolean {
  if (!args.enabled) return false;
  if (args.lastAutoBackupMs === null) return true;
  return args.nowMs - args.lastAutoBackupMs >= args.intervalHours * 3_600_000;
}
