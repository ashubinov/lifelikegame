import { z } from 'zod';
import { REMINDER_KINDS, type PlannedReminder, type ReminderKind } from '@/domain/reminders/plan';
import type { Clock } from '@/domain/time';
import { newId } from '@/lib/id';
import type { DbExecutor } from '../client';

export const REMINDER_STATUSES = ['pending', 'delivered', 'skipped', 'dropped'] as const;
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

const payloadSchema = z
  .object({
    route: z.string().optional(),
    staleAt: z.string().optional(),
    date: z.string().optional(),
  })
  .catch({});

const reminderRow = z.object({
  id: z.string(),
  entity_type: z.string(),
  entity_id: z.string().nullable(),
  title: z.string(),
  body: z.string(),
  fire_at: z.string(),
  delivered_at: z.string().nullable(),
  snoozed_until: z.string().nullable(),
  created_at: z.string(),
  kind: z.enum(REMINDER_KINDS).catch('custom'),
  status: z.enum(REMINDER_STATUSES).catch('pending'),
  dedupe_key: z.string().nullable(),
  payload: z.string(),
});

export interface Reminder {
  id: string;
  kind: ReminderKind;
  entityType: string;
  entityId: string | null;
  title: string;
  body: string;
  fireAt: string;
  /** When it should fire now: the snooze, if any, else `fireAt`. */
  effectiveAt: string;
  staleAt: string | null;
  route: string | null;
  date: string | null;
  status: ReminderStatus;
  deliveredAt: string | null;
  snoozedUntil: string | null;
  dedupeKey: string | null;
}

function map(row: z.infer<typeof reminderRow>): Reminder {
  let payload: z.infer<typeof payloadSchema>;
  try {
    payload = payloadSchema.parse(JSON.parse(row.payload));
  } catch {
    payload = {};
  }
  return {
    id: row.id,
    kind: row.kind,
    entityType: row.entity_type,
    entityId: row.entity_id,
    title: row.title,
    body: row.body,
    fireAt: row.fire_at,
    effectiveAt: row.snoozed_until ?? row.fire_at,
    staleAt: payload.staleAt ?? null,
    route: payload.route ?? null,
    date: payload.date ?? null,
    status: row.status,
    deliveredAt: row.delivered_at,
    snoozedUntil: row.snoozed_until,
    dedupeKey: row.dedupe_key,
  };
}

/** The reminders the scheduler keeps (docs/02-data-model.md "Reminders", migration 0007). */
export function createRemindersRepo(db: DbExecutor, clock: Clock) {
  return {
    async get(id: string): Promise<Reminder | undefined> {
      const row = await db.selectOne('SELECT * FROM reminders WHERE id = ?', [id], reminderRow);
      return row ? map(row) : undefined;
    },

    /** Every key the table already knows (any status): generated reminders are created once. */
    async knownKeys(keys: readonly string[]): Promise<Set<string>> {
      const known = new Set<string>();
      for (let i = 0; i < keys.length; i += 400) {
        const chunk = keys.slice(i, i + 400);
        const rows = await db.select(
          `SELECT dedupe_key FROM reminders WHERE dedupe_key IN (${chunk.map(() => '?').join(', ')})`,
          chunk,
          z.object({ dedupe_key: z.string() }),
        );
        for (const row of rows) known.add(row.dedupe_key);
      }
      return known;
    },

    /** Pending generated reminders that were not snoozed (the ones a re-plan may remove). */
    async listPendingGenerated(): Promise<Reminder[]> {
      const rows = await db.select(
        `SELECT * FROM reminders
          WHERE status = 'pending' AND dedupe_key IS NOT NULL AND snoozed_until IS NULL`,
        [],
        reminderRow,
      );
      return rows.map(map);
    },

    async insertPlanned(reminder: PlannedReminder): Promise<string> {
      const id = newId(clock.now());
      await db.execute(
        `INSERT OR IGNORE INTO reminders (id, entity_type, entity_id, title, body, fire_at, kind,
                                          status, dedupe_key, payload, created_at)
         VALUES (?, ?, ?, ?, '', ?, ?, 'pending', ?, ?, ?)`,
        [
          id,
          reminder.entityType,
          reminder.entityId,
          reminder.title,
          reminder.fireAt.toISOString(),
          reminder.kind,
          reminder.dedupeKey,
          JSON.stringify({
            route: reminder.route,
            staleAt: reminder.staleAt.toISOString(),
            date: reminder.date,
          }),
          clock.now().toISOString(),
        ],
      );
      return id;
    },

    async deleteMany(ids: readonly string[]): Promise<void> {
      for (let i = 0; i < ids.length; i += 400) {
        const chunk = ids.slice(i, i + 400);
        await db.execute(
          `DELETE FROM reminders WHERE id IN (${chunk.map(() => '?').join(', ')})`,
          chunk,
        );
      }
    },

    /** Pending reminders whose (snoozed) moment has come, oldest first. */
    async listDue(now: Date): Promise<Reminder[]> {
      const rows = await db.select(
        `SELECT * FROM reminders
          WHERE status = 'pending' AND COALESCE(snoozed_until, fire_at) <= ?
          ORDER BY COALESCE(snoozed_until, fire_at)`,
        [now.toISOString()],
        reminderRow,
      );
      return rows.map(map);
    },

    /** The next pending moment after `now` (the scheduler can sleep until then). */
    async nextPendingAt(now: Date): Promise<string | null> {
      const row = await db.selectOne(
        `SELECT MIN(COALESCE(snoozed_until, fire_at)) AS at FROM reminders
          WHERE status = 'pending' AND COALESCE(snoozed_until, fire_at) > ?`,
        [now.toISOString()],
        z.object({ at: z.string().nullable() }),
      );
      return row?.at ?? null;
    },

    /** Marks a pending reminder; returns `false` when it was already handled (no double fire). */
    async mark(
      id: string,
      status: Exclude<ReminderStatus, 'pending'>,
      text?: { title: string; body: string },
    ): Promise<boolean> {
      const result = await db.execute(
        `UPDATE reminders SET status = ?, delivered_at = ?,
                title = COALESCE(?, title), body = COALESCE(?, body)
          WHERE id = ? AND status = 'pending'`,
        [status, clock.now().toISOString(), text?.title ?? null, text?.body ?? null, id],
      );
      return result.rowsAffected > 0;
    },

    /** Puts a reminder back in the queue to fire again at `until`. */
    async snooze(id: string, until: Date): Promise<void> {
      await db.execute(
        `UPDATE reminders SET status = 'pending', snoozed_until = ?, delivered_at = NULL WHERE id = ?`,
        [until.toISOString(), id],
      );
    },

    /** The newest delivered reminders (the in-app list where snooze is offered). */
    async listRecentDelivered(limit = 20): Promise<Reminder[]> {
      const rows = await db.select(
        `SELECT * FROM reminders WHERE status = 'delivered'
          ORDER BY delivered_at DESC LIMIT ?`,
        [limit],
        reminderRow,
      );
      return rows.map(map);
    },

    /** Forgets handled reminders older than `before` (the table stays small). */
    async pruneHandled(before: Date): Promise<void> {
      await db.execute(`DELETE FROM reminders WHERE status <> 'pending' AND fire_at < ?`, [
        before.toISOString(),
      ]);
    },
  };
}

export type RemindersRepo = ReturnType<typeof createRemindersRepo>;
