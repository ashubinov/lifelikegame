import { z } from 'zod';
import { DIFFICULTIES } from '@/domain/tasks/types';
import type { DbExecutor } from '../client';

const doneTaskRow = z.object({
  id: z.string(),
  completed_at: z.string(),
  completed_date: z.string().nullable(),
  due_date: z.string().nullable(),
  difficulty: z.enum(DIFFICULTIES).catch('easy'),
  goal_id: z.string().nullable(),
  area_id: z.string().nullable(),
});
const taskSkillRow = z.object({ task_id: z.string(), skill_id: z.string(), tree_id: z.string() });
const taskTagRow = z.object({ task_id: z.string(), name: z.string() });
const plannedRow = z.object({ date: z.string(), total: z.number(), done: z.number() });
const habitLogRow = z.object({ habit_id: z.string(), date: z.string() });
const goalRow = z.object({
  id: z.string(),
  completed_at: z.string(),
  area_id: z.string().nullable(),
  size: z.string(),
});
const milestoneRow = z.object({ id: z.string(), goal_id: z.string(), completed_at: z.string() });
const xpRow = z.object({ date: z.string(), total: z.number() });
const focusRow = z.object({
  started_at: z.string(),
  actual_minutes: z.number().nullable(),
  completed: z.number(),
});
const noteRow = z.object({ created_at: z.string(), word_count: z.number().nullable() });
const reviewRow = z.object({ type: z.string(), period_start: z.string() });
const proposalRow = z.object({ applied_at: z.string() });
const reviewFullRow = z.object({
  period_start: z.string(),
  period_end: z.string(),
  mood: z.number().nullable(),
  energy: z.number().nullable(),
  answers: z.string().nullable(),
  top3_next: z.string().nullable(),
});

export type DoneTaskRow = z.infer<typeof doneTaskRow>;
export type TaskSkillRow = z.infer<typeof taskSkillRow>;
export type TaskTagRow = z.infer<typeof taskTagRow>;
export type PlannedDayRow = z.infer<typeof plannedRow>;
export type HabitLogRow = z.infer<typeof habitLogRow>;
export type GoalDoneRow = z.infer<typeof goalRow>;
export type MilestoneDoneRow = z.infer<typeof milestoneRow>;
export type FocusRow = z.infer<typeof focusRow>;
export type NoteRow = z.infer<typeof noteRow>;
export type ReviewRow = z.infer<typeof reviewRow>;

/**
 * Raw rows for the achievement engine and the profile's lifetime stats. No rules live here: the
 * service turns the rows into facts, and the pure calculators in `domain/achievements` count them.
 */
export function createFactsRepo(db: DbExecutor) {
  // Top-level, live, finished tasks. Series templates (they carry the `recurrence` rule) are
  // never "done", but the filter keeps the intent explicit.
  const DONE_TASKS = `t.status = 'done' AND t.deleted_at IS NULL AND t.parent_task_id IS NULL
                      AND t.recurrence IS NULL AND t.completed_at IS NOT NULL`;

  return {
    async doneTasks(): Promise<DoneTaskRow[]> {
      return db.select(
        `SELECT t.id, t.completed_at, t.completed_date, t.due_date, t.difficulty, t.goal_id,
                g.area_id AS area_id
           FROM tasks t LEFT JOIN goals g ON g.id = t.goal_id
          WHERE ${DONE_TASKS}`,
        [],
        doneTaskRow,
      );
    },

    async doneTaskSkills(): Promise<TaskSkillRow[]> {
      return db.select(
        `SELECT ts.task_id, ts.skill_id, s.tree_id
           FROM task_skills ts
           JOIN tasks t ON t.id = ts.task_id
           JOIN skills s ON s.id = ts.skill_id
          WHERE ${DONE_TASKS}`,
        [],
        taskSkillRow,
      );
    },

    async doneTaskTags(): Promise<TaskTagRow[]> {
      return db.select(
        `SELECT tt.task_id, g.name
           FROM task_tags tt
           JOIN tasks t ON t.id = tt.task_id
           JOIN tags g ON g.id = tt.tag_id
          WHERE ${DONE_TASKS}`,
        [],
        taskTagRow,
      );
    },

    /** Planned top-level tasks per day up to `until`: how many, and how many are done. */
    async plannedDays(until: string): Promise<PlannedDayRow[]> {
      return db.select(
        `SELECT scheduled_date AS date, COUNT(*) AS total,
                SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done
           FROM tasks
          WHERE parent_task_id IS NULL AND deleted_at IS NULL AND recurrence IS NULL
            AND status <> 'cancelled' AND scheduled_date IS NOT NULL AND scheduled_date <= ?
          GROUP BY scheduled_date`,
        [until],
        plannedRow,
      );
    },

    async doneHabitLogs(): Promise<HabitLogRow[]> {
      return db.select(
        `SELECT l.habit_id, l.date
           FROM habit_logs l JOIN habits h ON h.id = l.habit_id
          WHERE l.status = 'done' AND h.deleted_at IS NULL`,
        [],
        habitLogRow,
      );
    },

    async completedGoals(): Promise<GoalDoneRow[]> {
      return db.select(
        `SELECT id, completed_at, area_id, size FROM goals
          WHERE status = 'completed' AND deleted_at IS NULL AND completed_at IS NOT NULL`,
        [],
        goalRow,
      );
    },

    async doneMilestones(): Promise<MilestoneDoneRow[]> {
      return db.select(
        `SELECT m.id, m.goal_id, m.completed_at
           FROM milestones m JOIN goals g ON g.id = m.goal_id
          WHERE m.status = 'done' AND m.deleted_at IS NULL AND g.deleted_at IS NULL
            AND m.completed_at IS NOT NULL`,
        [],
        milestoneRow,
      );
    },

    /** Live profile XP per logical date. */
    async profileXpByDate(): Promise<{ date: string; total: number }[]> {
      return db.select(
        `SELECT logical_date AS date, SUM(amount) AS total FROM xp_events
          WHERE reverted_at IS NULL AND counts_for_profile = 1 GROUP BY logical_date`,
        [],
        xpRow,
      );
    },

    async focusSessions(): Promise<FocusRow[]> {
      return db.select(
        'SELECT started_at, actual_minutes, completed FROM focus_sessions WHERE ended_at IS NOT NULL',
        [],
        focusRow,
      );
    },

    async notes(): Promise<NoteRow[]> {
      return db.select(
        "SELECT created_at, word_count FROM notes WHERE deleted_at IS NULL AND kind = 'note' AND origin != 'import'",
        [],
        noteRow,
      );
    },

    async reviews(): Promise<ReviewRow[]> {
      return db.select('SELECT type, period_start FROM reviews', [], reviewRow);
    },

    /** The newest reviews of one type (for the AI `get_reviews` tool). */
    async recentReviews(type: string, limit: number): Promise<z.infer<typeof reviewFullRow>[]> {
      return db.select(
        `SELECT period_start, period_end, mood, energy, answers, top3_next
           FROM reviews WHERE type = ? ORDER BY period_start DESC LIMIT ?`,
        [type, limit],
        reviewFullRow,
      );
    },

    async appliedProposals(): Promise<{ applied_at: string }[]> {
      return db.select(
        `SELECT applied_at FROM ai_proposals
          WHERE applied_at IS NOT NULL AND status IN ('applied', 'partially_applied', 'reverted')`,
        [],
        proposalRow,
      );
    },
  };
}

export type FactsRepo = ReturnType<typeof createFactsRepo>;
