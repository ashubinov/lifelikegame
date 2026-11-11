import { z } from 'zod';
import { wouldCreateCycle } from '@/domain/skills/graph';
import type { Skill, SkillEdge, SkillLink, SkillTree } from '@/domain/skills/types';
import type { Clock, LogicalDate } from '@/domain/time';
import { newId } from '@/lib/id';
import type { DbExecutor, SqlParam } from '../client';
import {
  mapSkillEdgeRow,
  mapSkillRow,
  mapSkillTreeRow,
  skillEdgeRowSchema,
  skillRowSchema,
  skillTreeRowSchema,
} from '../schemas/skill';

const TREE_COLUMNS = {
  name: 'name',
  description: 'description',
  icon: 'icon',
  color: 'color',
  goalId: 'goal_id',
  sortOrder: 'sort_order',
} as const;

const SKILL_COLUMNS = {
  name: 'name',
  description: 'description',
  icon: 'icon',
  color: 'color',
  maxLevel: 'max_level',
  tier: 'tier',
  posX: 'pos_x',
  posY: 'pos_y',
  resources: 'resources',
  masteryCriteria: 'mastery_criteria',
  notePath: 'note_path',
} as const;

export type TreeColumnPatch = {
  [K in keyof typeof TREE_COLUMNS]?: K extends keyof SkillTree ? SkillTree[K] : never;
};
export type SkillColumnPatch = {
  [K in keyof typeof SKILL_COLUMNS]?: K extends keyof Skill ? Skill[K] : never;
};

export interface InsertTree {
  id?: string;
  name: string;
  description?: string | null;
  icon?: string | null;
  color?: string | null;
  goalId?: string | null;
  source?: SkillTree['source'];
  proposalId?: string | null;
  sortOrder: number;
}

export interface InsertSkill {
  id?: string;
  treeId: string;
  name: string;
  description?: string | null;
  icon?: string | null;
  color?: string | null;
  maxLevel?: number;
  tier?: number;
  posX?: number | null;
  posY?: number | null;
  resources?: Skill['resources'];
  masteryCriteria?: string | null;
  source?: Skill['source'];
  proposalId?: string | null;
}

/** A prerequisite that would close a loop, or a duplicate: the DAG invariant (invariant 1). */
export class SkillGraphError extends Error {
  constructor(
    readonly code: 'cycle' | 'duplicate' | 'self',
    message: string,
  ) {
    super(message);
    this.name = 'SkillGraphError';
  }
}

const CHUNK = 400;
const numberRow = z.object({ n: z.number().nullable() });
const totalRow = z.object({ skill_id: z.string(), total: z.number() });
const dayRow = z.object({ date: z.string(), n: z.number() });
const taskLinkRow = z.object({
  task_id: z.string(),
  skill_id: z.string(),
  weight: z.number(),
});
const linkedTaskRow = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  scheduled_date: z.string().nullable(),
  completed_date: z.string().nullable(),
  completed_at: z.string().nullable(),
  weight: z.number(),
});
const linkedHabitRow = z.object({ id: z.string(), title: z.string() });
const idRow = z.object({ id: z.string() });
const goalSkillRow = z.object({ goal_id: z.string(), skill_id: z.string() });

export interface LinkedTask {
  id: string;
  title: string;
  status: string;
  scheduledDate: LogicalDate | null;
  completedDate: LogicalDate | null;
  completedAt: string | null;
  weight: number;
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

function toSkillParam(field: keyof typeof SKILL_COLUMNS, value: unknown): SqlParam {
  if (field === 'resources') return JSON.stringify(value);
  return value as SqlParam;
}

/** Skill trees, skills, prerequisite edges, XP totals and the links to tasks and goals. */
export function createSkillsRepo(db: DbExecutor, clock: Clock) {
  const nowIso = (): string => clock.now().toISOString();

  /** Edges whose two skills and tree are all live. */
  const LIVE_EDGES = `
    SELECT e.* FROM skill_edges e
      JOIN skills f ON f.id = e.from_skill_id
      JOIN skills t ON t.id = e.to_skill_id
      JOIN skill_trees tr ON tr.id = f.tree_id
     WHERE f.deleted_at IS NULL AND t.deleted_at IS NULL AND tr.deleted_at IS NULL`;

  return {
    // ---- Trees ------------------------------------------------------------------------

    async getTree(id: string): Promise<SkillTree | undefined> {
      const row = await db.selectOne(
        'SELECT * FROM skill_trees WHERE id = ?',
        [id],
        skillTreeRowSchema,
      );
      return row ? mapSkillTreeRow(row) : undefined;
    },

    async listTrees(): Promise<SkillTree[]> {
      const rows = await db.select(
        'SELECT * FROM skill_trees WHERE deleted_at IS NULL ORDER BY sort_order, created_at',
        [],
        skillTreeRowSchema,
      );
      return rows.map(mapSkillTreeRow);
    },

    async maxTreeSortOrder(): Promise<number | null> {
      const row = await db.selectOne(
        'SELECT MAX(sort_order) AS n FROM skill_trees WHERE deleted_at IS NULL',
        [],
        numberRow,
      );
      return row?.n ?? null;
    },

    async insertTree(input: InsertTree): Promise<string> {
      const at = nowIso();
      const id = input.id ?? newId(clock.now());
      await db.execute(
        `INSERT INTO skill_trees (
           id, name, description, icon, color, goal_id, source, proposal_id, sort_order,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.name,
          input.description ?? null,
          input.icon ?? null,
          input.color ?? null,
          input.goalId ?? null,
          input.source ?? 'user',
          input.proposalId ?? null,
          input.sortOrder,
          at,
          at,
        ],
      );
      return id;
    },

    async updateTree(id: string, patch: TreeColumnPatch): Promise<void> {
      const fields = (Object.keys(patch) as (keyof typeof TREE_COLUMNS)[]).filter(
        (field) => patch[field] !== undefined,
      );
      if (fields.length === 0) return;
      const assignments = fields.map((field) => `${TREE_COLUMNS[field]} = ?`);
      await db.execute(
        `UPDATE skill_trees SET ${assignments.join(', ')}, updated_at = ? WHERE id = ?`,
        [...fields.map((field) => patch[field] as SqlParam), nowIso(), id],
      );
    },

    async softDeleteTree(id: string): Promise<void> {
      const at = nowIso();
      await db.execute('UPDATE skill_trees SET deleted_at = ?, updated_at = ? WHERE id = ?', [
        at,
        at,
        id,
      ]);
    },

    async restoreTree(id: string): Promise<void> {
      await db.execute('UPDATE skill_trees SET deleted_at = NULL, updated_at = ? WHERE id = ?', [
        nowIso(),
        id,
      ]);
    },

    // ---- Skills -----------------------------------------------------------------------

    /** One skill by id, deleted ones included (undo needs them). */
    async getSkill(id: string): Promise<Skill | undefined> {
      const row = await db.selectOne('SELECT * FROM skills WHERE id = ?', [id], skillRowSchema);
      return row ? mapSkillRow(row) : undefined;
    },

    /** Live skills of live trees, oldest first (stable); optionally of one tree. */
    async listSkills(treeId?: string): Promise<Skill[]> {
      const rows = await db.select(
        `SELECT s.* FROM skills s JOIN skill_trees t ON t.id = s.tree_id
          WHERE s.deleted_at IS NULL AND t.deleted_at IS NULL
            ${treeId ? 'AND s.tree_id = ?' : ''}
          ORDER BY s.created_at, s.id`,
        treeId ? [treeId] : [],
        skillRowSchema,
      );
      return rows.map(mapSkillRow);
    },

    async insertSkill(input: InsertSkill): Promise<string> {
      const at = nowIso();
      const id = input.id ?? newId(clock.now());
      await db.execute(
        `INSERT INTO skills (
           id, tree_id, name, description, icon, color, max_level, tier, pos_x, pos_y, resources,
           mastery_criteria, source, proposal_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.treeId,
          input.name,
          input.description ?? null,
          input.icon ?? null,
          input.color ?? null,
          input.maxLevel ?? 10,
          input.tier ?? 0,
          input.posX ?? null,
          input.posY ?? null,
          JSON.stringify(input.resources ?? []),
          input.masteryCriteria ?? null,
          input.source ?? 'user',
          input.proposalId ?? null,
          at,
          at,
        ],
      );
      return id;
    },

    async updateSkill(id: string, patch: SkillColumnPatch): Promise<void> {
      const fields = (Object.keys(patch) as (keyof typeof SKILL_COLUMNS)[]).filter(
        (field) => patch[field] !== undefined,
      );
      if (fields.length === 0) return;
      const assignments = fields.map((field) => `${SKILL_COLUMNS[field]} = ?`);
      await db.execute(`UPDATE skills SET ${assignments.join(', ')}, updated_at = ? WHERE id = ?`, [
        ...fields.map((field) => toSkillParam(field, patch[field])),
        nowIso(),
        id,
      ]);
    },

    async softDeleteSkill(id: string): Promise<void> {
      const at = nowIso();
      await db.execute('UPDATE skills SET deleted_at = ?, updated_at = ? WHERE id = ?', [
        at,
        at,
        id,
      ]);
    },

    async restoreSkill(id: string): Promise<void> {
      await db.execute('UPDATE skills SET deleted_at = NULL, updated_at = ? WHERE id = ?', [
        nowIso(),
        id,
      ]);
    },

    /** Forgets the manual position of every skill of a tree (layout reset). */
    async clearPositions(treeId: string): Promise<void> {
      await db.execute(
        `UPDATE skills SET pos_x = NULL, pos_y = NULL, updated_at = ?
          WHERE tree_id = ? AND (pos_x IS NOT NULL OR pos_y IS NOT NULL)`,
        [nowIso(), treeId],
      );
    },

    // ---- Edges ------------------------------------------------------------------------

    /** Edges between live skills of live trees; optionally of one tree. */
    async listEdges(treeId?: string): Promise<SkillEdge[]> {
      const rows = await db.select(
        `${LIVE_EDGES} ${treeId ? 'AND f.tree_id = ?' : ''} ORDER BY e.rowid`,
        treeId ? [treeId] : [],
        skillEdgeRowSchema,
      );
      return rows.map(mapSkillEdgeRow);
    },

    async getEdge(id: string): Promise<SkillEdge | undefined> {
      const row = await db.selectOne(
        'SELECT * FROM skill_edges WHERE id = ?',
        [id],
        skillEdgeRowSchema,
      );
      return row ? mapSkillEdgeRow(row) : undefined;
    },

    async findEdge(from: string, to: string): Promise<SkillEdge | undefined> {
      const row = await db.selectOne(
        'SELECT * FROM skill_edges WHERE from_skill_id = ? AND to_skill_id = ?',
        [from, to],
        skillEdgeRowSchema,
      );
      return row ? mapSkillEdgeRow(row) : undefined;
    },

    /** Every edge of a skill, whether its other end is deleted or not (used when deleting). */
    async edgesOfSkill(skillId: string): Promise<SkillEdge[]> {
      const rows = await db.select(
        'SELECT * FROM skill_edges WHERE from_skill_id = ? OR to_skill_id = ?',
        [skillId, skillId],
        skillEdgeRowSchema,
      );
      return rows.map(mapSkillEdgeRow);
    },

    /**
     * Adds the prerequisite `from → to`. Rejects loops and duplicates here as well as in the
     * service: the DAG invariant must hold no matter who calls.
     */
    async insertEdge(
      from: string,
      to: string,
      requiredLevel: number,
      id?: string,
    ): Promise<string> {
      if (from === to) throw new SkillGraphError('self', 'A skill cannot require itself');
      if (await this.findEdge(from, to)) {
        throw new SkillGraphError('duplicate', 'This prerequisite already exists');
      }
      const all = await db.select('SELECT * FROM skill_edges', [], skillEdgeRowSchema);
      if (wouldCreateCycle(all.map(mapSkillEdgeRow), from, to)) {
        throw new SkillGraphError('cycle', 'The prerequisite would close a loop');
      }
      const edgeId = id ?? newId(clock.now());
      await db.execute(
        `INSERT INTO skill_edges (id, from_skill_id, to_skill_id, required_level)
         VALUES (?, ?, ?, ?)`,
        [edgeId, from, to, requiredLevel],
      );
      return edgeId;
    },

    async updateEdgeLevel(id: string, requiredLevel: number): Promise<void> {
      await db.execute('UPDATE skill_edges SET required_level = ? WHERE id = ?', [
        requiredLevel,
        id,
      ]);
    },

    async deleteEdge(id: string): Promise<void> {
      await db.execute('DELETE FROM skill_edges WHERE id = ?', [id]);
    },

    // ---- XP (derived from the ledger) -------------------------------------------------

    /** Live ledger total per skill (skills with no events are absent). */
    async xpTotals(): Promise<Map<string, number>> {
      const rows = await db.select(
        `SELECT skill_id, SUM(amount) AS total FROM xp_events
          WHERE skill_id IS NOT NULL AND reverted_at IS NULL
          GROUP BY skill_id`,
        [],
        totalRow,
      );
      return new Map(rows.map((row) => [row.skill_id, row.total]));
    },

    /**
     * The last logical date each skill earned XP (decay events and reverted ones left out), for
     * skill decay (docs/04-gamification.md §5.3).
     */
    async lastXpDates(): Promise<Map<string, LogicalDate>> {
      const rows = await db.select(
        `SELECT skill_id, MAX(logical_date) AS date FROM xp_events
          WHERE skill_id IS NOT NULL AND reverted_at IS NULL AND amount > 0
            AND reason <> 'skill_decay'
          GROUP BY skill_id`,
        [],
        z.object({ skill_id: z.string(), date: z.string() }),
      );
      return new Map(rows.map((row) => [row.skill_id, row.date]));
    },

    /** Net XP per logical date of one skill (the mini chart), oldest first. */
    async xpHistory(skillId: string, from?: LogicalDate): Promise<{ date: string; xp: number }[]> {
      const rows = await db.select(
        `SELECT logical_date AS date, SUM(amount) AS n FROM xp_events
          WHERE skill_id = ? AND reverted_at IS NULL ${from ? 'AND logical_date >= ?' : ''}
          GROUP BY logical_date ORDER BY logical_date`,
        from ? [skillId, from] : [skillId],
        dayRow,
      );
      return rows.map((row) => ({ date: row.date, xp: row.n }));
    },

    // ---- Task ↔ skill links -----------------------------------------------------------

    /** Links of the given tasks to live skills, in the order they were linked. */
    async taskSkills(taskIds: readonly string[]): Promise<Map<string, SkillLink[]>> {
      const map = new Map<string, SkillLink[]>();
      for (let i = 0; i < taskIds.length; i += CHUNK) {
        const ids = taskIds.slice(i, i + CHUNK);
        const rows = await db.select(
          `SELECT ts.task_id, ts.skill_id, ts.weight
             FROM task_skills ts
             JOIN skills s ON s.id = ts.skill_id
             JOIN skill_trees t ON t.id = s.tree_id
            WHERE ts.task_id IN (${placeholders(ids.length)})
              AND s.deleted_at IS NULL AND t.deleted_at IS NULL
            ORDER BY ts.rowid`,
          ids,
          taskLinkRow,
        );
        for (const row of rows) {
          const list = map.get(row.task_id) ?? [];
          list.push({ skillId: row.skill_id, weight: row.weight });
          map.set(row.task_id, list);
        }
      }
      return map;
    },

    /** Replaces a task's skills. */
    async setTaskSkills(taskId: string, links: readonly SkillLink[]): Promise<void> {
      await db.execute('DELETE FROM task_skills WHERE task_id = ?', [taskId]);
      for (const link of links) {
        await db.execute('INSERT INTO task_skills (task_id, skill_id, weight) VALUES (?, ?, ?)', [
          taskId,
          link.skillId,
          link.weight,
        ]);
      }
    },

    /** Every raw link row of a task, deleted skills included (so undo can put it back as it was). */
    async rawTaskSkills(taskId: string): Promise<SkillLink[]> {
      const rows = await db.select(
        'SELECT task_id, skill_id, weight FROM task_skills WHERE task_id = ? ORDER BY rowid',
        [taskId],
        taskLinkRow,
      );
      return rows.map((row) => ({ skillId: row.skill_id, weight: row.weight }));
    },

    /** Tasks linked to a skill: the open ones and the done ones, newest first. */
    async tasksOfSkill(skillId: string): Promise<LinkedTask[]> {
      const rows = await db.select(
        `SELECT t.id, t.title, t.status, t.scheduled_date, t.completed_date, t.completed_at,
                ts.weight
           FROM task_skills ts JOIN tasks t ON t.id = ts.task_id
          WHERE ts.skill_id = ? AND t.deleted_at IS NULL AND t.recurrence IS NULL
            AND t.status <> 'cancelled'
          ORDER BY t.created_at DESC`,
        [skillId],
        linkedTaskRow,
      );
      return rows.map((row) => ({
        id: row.id,
        title: row.title,
        status: row.status,
        scheduledDate: row.scheduled_date,
        completedDate: row.completed_date,
        completedAt: row.completed_at,
        weight: row.weight,
      }));
    },

    /** Live, unarchived habits that feed a skill. */
    async habitsOfSkill(skillId: string): Promise<{ id: string; title: string }[]> {
      return db.select(
        `SELECT id, title FROM habits
          WHERE skill_id = ? AND deleted_at IS NULL AND archived_at IS NULL
          ORDER BY sort_order, created_at`,
        [skillId],
        linkedHabitRow,
      );
    },

    // ---- Goal ↔ skill links -----------------------------------------------------------

    async goalSkillIds(goalId: string): Promise<string[]> {
      const rows = await db.select(
        `SELECT gs.skill_id AS id FROM goal_skills gs
           JOIN skills s ON s.id = gs.skill_id
           JOIN skill_trees t ON t.id = s.tree_id
          WHERE gs.goal_id = ? AND s.deleted_at IS NULL AND t.deleted_at IS NULL
          ORDER BY gs.rowid`,
        [goalId],
        idRow,
      );
      return rows.map((row) => row.id);
    },

    /** `skillId → goalIds` for the live goals linked to the given skills. */
    async goalsOfSkills(skillIds: readonly string[]): Promise<Map<string, string[]>> {
      const map = new Map<string, string[]>();
      for (let i = 0; i < skillIds.length; i += CHUNK) {
        const ids = skillIds.slice(i, i + CHUNK);
        const rows = await db.select(
          `SELECT gs.goal_id, gs.skill_id FROM goal_skills gs
             JOIN goals g ON g.id = gs.goal_id
            WHERE gs.skill_id IN (${placeholders(ids.length)}) AND g.deleted_at IS NULL`,
          ids,
          goalSkillRow,
        );
        for (const row of rows) {
          const list = map.get(row.skill_id) ?? [];
          list.push(row.goal_id);
          map.set(row.skill_id, list);
        }
      }
      return map;
    },

    async setGoalSkills(goalId: string, skillIds: readonly string[]): Promise<void> {
      await db.execute('DELETE FROM goal_skills WHERE goal_id = ?', [goalId]);
      for (const skillId of new Set(skillIds)) {
        await db.execute('INSERT INTO goal_skills (goal_id, skill_id) VALUES (?, ?)', [
          goalId,
          skillId,
        ]);
      }
    },

    async rawGoalSkillIds(goalId: string): Promise<string[]> {
      const rows = await db.select(
        'SELECT skill_id AS id FROM goal_skills WHERE goal_id = ? ORDER BY rowid',
        [goalId],
        idRow,
      );
      return rows.map((row) => row.id);
    },
  };
}

export type SkillsRepo = ReturnType<typeof createSkillsRepo>;
