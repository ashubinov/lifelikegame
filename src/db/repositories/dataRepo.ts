/**
 * Whole-database chores for Settings → Data (docs/features/settings.md "Data"):
 *  - `dump` / `replaceAll`: the JSON export and import of every table;
 *  - the trash: soft-deleted goals, milestones, tasks, habits, skill trees, skills and the user's
 *    own achievements, with restore and purge.
 *
 * The dump keeps each row's `rowid` (as `__rowid`), so the full-text index of the notes, whose
 * rows point at `notes.rowid`, stays consistent after an import.
 */
import { z } from 'zod';
import type { Clock } from '@/domain/time';
import type { DbClient, DbExecutor } from '../client';

export const ROWID_KEY = '__rowid';

/** Bookkeeping tables of SQLite and sqlx: never exported, never replaced. */
function isInternalTable(name: string): boolean {
  return name.startsWith('sqlite_') || name.startsWith('_sqlx');
}

const masterRowSchema = z.object({ name: z.string(), sql: z.string().nullable() });
const anyRowSchema = z.record(z.string(), z.unknown());
const columnSchema = z.object({ name: z.string() });

export type TableRows = Record<string, Record<string, unknown>[]>;

/** The exportable tables: ordinary tables and FTS tables, without the FTS shadow tables. */
export async function listDataTables(db: DbExecutor): Promise<string[]> {
  const rows = await db.select(
    "SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name",
    [],
    masterRowSchema,
  );
  const virtual = rows
    .filter((row) => /^CREATE VIRTUAL TABLE/i.test(row.sql ?? ''))
    .map((row) => row.name);
  return rows
    .map((row) => row.name)
    .filter((name) => !isInternalTable(name))
    .filter((name) => !virtual.some((table) => name !== table && name.startsWith(`${table}_`)));
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

async function selectAll(db: DbExecutor, table: string): Promise<Record<string, unknown>[]> {
  const quoted = quoteIdent(table);
  try {
    return await db.select(
      `SELECT rowid AS ${ROWID_KEY}, * FROM ${quoted} ORDER BY rowid`,
      [],
      anyRowSchema,
    );
  } catch {
    // WITHOUT ROWID tables have no rowid.
    return db.select(`SELECT * FROM ${quoted}`, [], anyRowSchema);
  }
}

async function columnsOf(db: DbExecutor, table: string): Promise<string[]> {
  const rows = await db.select(`SELECT name FROM pragma_table_info(?)`, [table], columnSchema);
  return rows.map((row) => row.name);
}

/** Only plain JSON scalars go back into SQLite. */
function toParam(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return JSON.stringify(value);
}

/** Rows per INSERT statement (SQLite's default limit is 32 766 parameters). */
const INSERT_BATCH = 200;

export interface TrashItem {
  type: TrashType;
  id: string;
  title: string;
  deletedAt: string;
  /** The goal of a milestone, the tree of a skill (display only). */
  parentTitle: string | null;
}

export const TRASH_TYPES = [
  'goal',
  'milestone',
  'task',
  'habit',
  'skill_tree',
  'skill',
  'achievement',
] as const;
export type TrashType = (typeof TRASH_TYPES)[number];

const trashRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  deleted_at: z.string(),
  parent_title: z.string().nullable(),
});

/**
 * One query per type. Children hidden together with a deleted parent (a skill of a deleted tree,
 * a milestone of a deleted goal, an instance of a deleted recurring template) are not listed:
 * they come back and go away with their parent.
 */
const TRASH_QUERIES: Record<TrashType, string> = {
  goal: `SELECT id, title, deleted_at, NULL AS parent_title FROM goals WHERE deleted_at IS NOT NULL`,
  milestone: `SELECT m.id, m.title, m.deleted_at, g.title AS parent_title
      FROM milestones m JOIN goals g ON g.id = m.goal_id
     WHERE m.deleted_at IS NOT NULL AND g.deleted_at IS NULL`,
  task: `SELECT t.id, t.title, t.deleted_at, p.title AS parent_title
      FROM tasks t LEFT JOIN tasks p ON p.id = t.parent_task_id
     WHERE t.deleted_at IS NOT NULL
       AND (p.id IS NULL OR p.deleted_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM tasks r
                        WHERE r.id = t.recurrence_parent_id AND r.deleted_at IS NOT NULL)`,
  habit: `SELECT id, title, deleted_at, NULL AS parent_title FROM habits WHERE deleted_at IS NOT NULL`,
  skill_tree: `SELECT id, name AS title, deleted_at, NULL AS parent_title FROM skill_trees
     WHERE deleted_at IS NOT NULL`,
  skill: `SELECT s.id, s.name AS title, s.deleted_at, tr.name AS parent_title
      FROM skills s JOIN skill_trees tr ON tr.id = s.tree_id
     WHERE s.deleted_at IS NOT NULL AND tr.deleted_at IS NULL`,
  achievement: `SELECT id, title, deleted_at, NULL AS parent_title FROM achievements
     WHERE deleted_at IS NOT NULL AND source <> 'builtin'`,
};

const TRASH_TABLE: Record<TrashType, string> = {
  goal: 'goals',
  milestone: 'milestones',
  task: 'tasks',
  habit: 'habits',
  skill_tree: 'skill_trees',
  skill: 'skills',
  achievement: 'achievements',
};

/** Instances of a recurring template deleted together with it: within this many ms. */
const RECURRENCE_GROUP_MS = 5_000;

export interface DataRepo {
  /** Every row of every exportable table. */
  dump(): Promise<TableRows>;
  /** The newest applied migration (0 outside the app, where sqlx's table is missing). */
  schemaVersion(): Promise<number>;
  /**
   * Replaces the content of every exportable table with `tables`, in one transaction. Tables the
   * file does not know are emptied; columns the database does not know are dropped; tables the
   * database does not know are ignored.
   */
  replaceAll(tables: TableRows): Promise<void>;
  listTrash(): Promise<TrashItem[]>;
  /** Clears `deleted_at` (and that of a recurring template's instances deleted with it). */
  restore(type: TrashType, id: string): Promise<boolean>;
  /** Deletes for good (children follow through `ON DELETE CASCADE`). The XP ledger is kept. */
  purge(type: TrashType, id: string): Promise<boolean>;
  /** Purges every item that has been in the trash longer than `days`. Returns how many. */
  purgeOlderThan(days: number): Promise<number>;
}

export function createDataRepo(db: DbClient, clock: Clock): DataRepo {
  const nowIso = (): string => clock.now().toISOString();

  async function recurrenceInstances(
    tx: DbExecutor,
    templateId: string,
    deletedAt: string,
  ): Promise<string[]> {
    const rows = await tx.select(
      'SELECT id, deleted_at FROM tasks WHERE recurrence_parent_id = ? AND deleted_at IS NOT NULL',
      [templateId],
      z.object({ id: z.string(), deleted_at: z.string() }),
    );
    const at = Date.parse(deletedAt);
    return rows
      .filter((row) => Math.abs(Date.parse(row.deleted_at) - at) <= RECURRENCE_GROUP_MS)
      .map((row) => row.id);
  }

  async function deletedAtOf(
    tx: DbExecutor,
    type: TrashType,
    id: string,
  ): Promise<string | undefined> {
    const row = await tx.selectOne(
      `SELECT deleted_at FROM ${TRASH_TABLE[type]} WHERE id = ? AND deleted_at IS NOT NULL`,
      [id],
      z.object({ deleted_at: z.string() }),
    );
    return row?.deleted_at;
  }

  async function purgeIn(tx: DbExecutor, type: TrashType, id: string): Promise<boolean> {
    const deletedAt = await deletedAtOf(tx, type, id);
    if (deletedAt === undefined) return false;
    const ids = [id];
    if (type === 'task') ids.push(...(await recurrenceInstances(tx, id, deletedAt)));
    for (const target of ids) {
      if (type === 'task' || type === 'habit') {
        await tx.execute('DELETE FROM reminders WHERE entity_id = ?', [target]);
      }
      await tx.execute(`DELETE FROM ${TRASH_TABLE[type]} WHERE id = ?`, [target]);
    }
    return true;
  }

  async function listTrash(): Promise<TrashItem[]> {
    const items: TrashItem[] = [];
    for (const type of TRASH_TYPES) {
      const rows = await db.select(TRASH_QUERIES[type], [], trashRowSchema);
      for (const row of rows) {
        items.push({
          type,
          id: row.id,
          title: row.title,
          deletedAt: row.deleted_at,
          parentTitle: row.parent_title,
        });
      }
    }
    return items.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  return {
    async dump() {
      const tables = await listDataTables(db);
      const result: TableRows = {};
      for (const table of tables) result[table] = await selectAll(db, table);
      return result;
    },

    async schemaVersion() {
      try {
        const row = await db.selectOne(
          'SELECT COALESCE(MAX(version), 0) AS v FROM _sqlx_migrations WHERE success = 1',
          [],
          z.object({ v: z.number() }),
        );
        return row?.v ?? 0;
      } catch {
        return 0;
      }
    },

    async replaceAll(tables) {
      await db.transaction(async (tx) => {
        // Parents and children arrive in alphabetical order: check the keys at COMMIT.
        await tx.execute('PRAGMA defer_foreign_keys = ON');
        const existing = await listDataTables(tx);
        for (const table of existing) await tx.execute(`DELETE FROM ${quoteIdent(table)}`);
        for (const table of existing) {
          const rows = tables[table];
          if (!rows || rows.length === 0) continue;
          const known = new Set(await columnsOf(tx, table));
          if (known.size === 0) {
            // FTS tables do not list their columns through table_info in every build.
            const sample = rows[0] ?? {};
            for (const key of Object.keys(sample)) if (key !== ROWID_KEY) known.add(key);
          }
          const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter(
            (column) => column === ROWID_KEY || known.has(column),
          );
          if (columns.length === 0) continue;
          const names = columns.map((column) =>
            column === ROWID_KEY ? 'rowid' : quoteIdent(column),
          );
          const perRow = `(${columns.map(() => '?').join(', ')})`;
          for (let start = 0; start < rows.length; start += INSERT_BATCH) {
            const batch = rows.slice(start, start + INSERT_BATCH);
            const params = batch.flatMap((row) => columns.map((column) => toParam(row[column])));
            await tx.execute(
              `INSERT INTO ${quoteIdent(table)} (${names.join(', ')}) VALUES ${batch
                .map(() => perRow)
                .join(', ')}`,
              params,
            );
          }
        }
      });
    },

    listTrash,

    restore(type, id) {
      return db.transaction(async (tx) => {
        const deletedAt = await deletedAtOf(tx, type, id);
        if (deletedAt === undefined) return false;
        const ids = [id];
        if (type === 'task') ids.push(...(await recurrenceInstances(tx, id, deletedAt)));
        for (const target of ids) {
          await tx.execute(
            `UPDATE ${TRASH_TABLE[type]} SET deleted_at = NULL, updated_at = ? WHERE id = ?`,
            [nowIso(), target],
          );
        }
        return true;
      });
    },

    purge(type, id) {
      return db.transaction((tx) => purgeIn(tx, type, id));
    },

    async purgeOlderThan(days) {
      const cutoff = new Date(clock.now().getTime() - days * 86_400_000).toISOString();
      const items = (await listTrash()).filter((item) => item.deletedAt < cutoff);
      if (items.length === 0) return 0;
      return db.transaction(async (tx) => {
        let count = 0;
        for (const item of items) if (await purgeIn(tx, item.type, item.id)) count += 1;
        return count;
      });
    },
  };
}
