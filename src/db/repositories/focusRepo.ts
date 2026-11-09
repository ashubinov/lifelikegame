import { z } from 'zod';
import type { Clock } from '@/domain/time';
import { newId } from '@/lib/id';
import type { DbExecutor } from '../client';
import { bool01 } from '../schemas/common';

const focusRow = z.object({
  id: z.string(),
  task_id: z.string().nullable(),
  skill_id: z.string().nullable(),
  planned_minutes: z.number().int(),
  started_at: z.string(),
  ended_at: z.string().nullable(),
  actual_minutes: z.number().int(),
  completed: bool01,
  interrupted_reason: z.string().nullable(),
});

export interface FocusSession {
  id: string;
  taskId: string | null;
  skillId: string | null;
  plannedMinutes: number;
  startedAt: string;
  endedAt: string | null;
  actualMinutes: number;
  completed: boolean;
  interruptedReason: string | null;
}

function map(row: z.infer<typeof focusRow>): FocusSession {
  return {
    id: row.id,
    taskId: row.task_id,
    skillId: row.skill_id,
    plannedMinutes: row.planned_minutes,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    actualMinutes: row.actual_minutes,
    completed: row.completed,
    interruptedReason: row.interrupted_reason,
  };
}

/** Focus (Pomodoro) sessions. A row without `ended_at` is the session that is running right now. */
export function createFocusRepo(db: DbExecutor, clock: Clock) {
  return {
    async insert(input: {
      taskId: string | null;
      skillId?: string | null;
      plannedMinutes: number;
    }): Promise<FocusSession> {
      const id = newId(clock.now());
      const startedAt = clock.now().toISOString();
      await db.execute(
        `INSERT INTO focus_sessions (id, task_id, skill_id, planned_minutes, started_at)
         VALUES (?, ?, ?, ?, ?)`,
        [id, input.taskId, input.skillId ?? null, input.plannedMinutes, startedAt],
      );
      return {
        id,
        taskId: input.taskId,
        skillId: input.skillId ?? null,
        plannedMinutes: input.plannedMinutes,
        startedAt,
        endedAt: null,
        actualMinutes: 0,
        completed: false,
        interruptedReason: null,
      };
    },

    /** The session that has started and not ended (the newest, if a crash ever left several). */
    async findActive(): Promise<FocusSession | undefined> {
      const row = await db.selectOne(
        'SELECT * FROM focus_sessions WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1',
        [],
        focusRow,
      );
      return row ? map(row) : undefined;
    },

    /** Ends a session. Returns `false` when it was already ended (nothing is written twice). */
    async finish(
      id: string,
      result: { endedAt: Date; actualMinutes: number; completed: boolean; reason: string | null },
    ): Promise<boolean> {
      const outcome = await db.execute(
        `UPDATE focus_sessions
            SET ended_at = ?, actual_minutes = ?, completed = ?, interrupted_reason = ?
          WHERE id = ? AND ended_at IS NULL`,
        [
          result.endedAt.toISOString(),
          result.actualMinutes,
          result.completed ? 1 : 0,
          result.reason,
          id,
        ],
      );
      return outcome.rowsAffected > 0;
    },

    /** Closes every other unfinished row (left by a crash) so exactly one session can be active. */
    async closeStale(exceptId: string | null, endedAt: Date): Promise<void> {
      await db.execute(
        `UPDATE focus_sessions SET ended_at = ?, actual_minutes = 0, interrupted_reason = 'stale'
          WHERE ended_at IS NULL AND id IS NOT ?`,
        [endedAt.toISOString(), exceptId],
      );
    },
  };
}

export type FocusRepo = ReturnType<typeof createFocusRepo>;
