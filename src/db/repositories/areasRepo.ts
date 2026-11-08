import { z } from 'zod';
import type { Area } from '@/domain/goals/types';
import type { Clock } from '@/domain/time';
import { newId } from '@/lib/id';
import type { DbExecutor } from '../client';
import { areaRowSchema, mapAreaRow } from '../schemas/goal';

export interface InsertArea {
  id?: string;
  name: string;
  color?: string | null;
  icon?: string | null;
  sortOrder: number;
  /** Re-creating a deleted area (undo) keeps its original timestamps. */
  createdAt?: string;
}

export interface AreaColumnPatch {
  name?: string;
  color?: string | null;
  icon?: string | null;
  sortOrder?: number;
}

const COLUMNS = {
  name: 'name',
  color: 'color',
  icon: 'icon',
  sortOrder: 'sort_order',
} as const;

const numberRow = z.object({ n: z.number().nullable() });
const idRow = z.object({ id: z.string() });

/** Life areas (docs/02-data-model.md "areas"): seeded, then user-editable. */
export function createAreasRepo(db: DbExecutor, clock: Clock) {
  const nowIso = (): string => clock.now().toISOString();

  return {
    async get(id: string): Promise<Area | undefined> {
      const row = await db.selectOne('SELECT * FROM areas WHERE id = ?', [id], areaRowSchema);
      return row ? mapAreaRow(row) : undefined;
    },

    /** Areas that are not archived, in the user's order. */
    async list(): Promise<Area[]> {
      const rows = await db.select(
        'SELECT * FROM areas WHERE archived_at IS NULL ORDER BY sort_order, created_at',
        [],
        areaRowSchema,
      );
      return rows.map(mapAreaRow);
    },

    async insert(input: InsertArea): Promise<string> {
      const at = nowIso();
      const id = input.id ?? newId(clock.now());
      await db.execute(
        `INSERT INTO areas (id, name, color, icon, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.name,
          input.color ?? null,
          input.icon ?? null,
          input.sortOrder,
          input.createdAt ?? at,
          at,
        ],
      );
      return id;
    },

    async update(id: string, patch: AreaColumnPatch): Promise<void> {
      const fields = (Object.keys(patch) as (keyof typeof COLUMNS)[]).filter(
        (field) => patch[field] !== undefined,
      );
      if (fields.length === 0) return;
      const assignments = fields.map((field) => `${COLUMNS[field]} = ?`);
      const params = fields.map((field) => patch[field] ?? null);
      await db.execute(`UPDATE areas SET ${assignments.join(', ')}, updated_at = ? WHERE id = ?`, [
        ...params,
        nowIso(),
        id,
      ]);
    },

    /** Removes the area; its goals keep existing with no area (`ON DELETE SET NULL`). */
    async delete(id: string): Promise<void> {
      await db.execute('DELETE FROM areas WHERE id = ?', [id]);
    },

    async maxSortOrder(): Promise<number | null> {
      const row = await db.selectOne('SELECT MAX(sort_order) AS n FROM areas', [], numberRow);
      return row?.n ?? null;
    },

    /** Ids of every goal (deleted ones too) that belongs to an area. */
    async goalIds(areaId: string): Promise<string[]> {
      const rows = await db.select('SELECT id FROM goals WHERE area_id = ?', [areaId], idRow);
      return rows.map((row) => row.id);
    },

    async setGoalsArea(goalIds: readonly string[], areaId: string | null): Promise<void> {
      for (const goalId of goalIds) {
        await db.execute('UPDATE goals SET area_id = ?, updated_at = ? WHERE id = ?', [
          areaId,
          nowIso(),
          goalId,
        ]);
      }
    },
  };
}

export type AreasRepo = ReturnType<typeof createAreasRepo>;
