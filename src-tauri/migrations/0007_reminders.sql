-- M9 (reminders scheduler, docs/features/notifications-tray-hotkeys.md): what the scheduler needs to
-- keep the `reminders` table in sync with tasks, habits and settings without firing twice.
--   kind        task_time | deadline | habit | morning_plan | evening_review | weekly_review |
--               streak_risk | custom
--   status      pending | delivered | skipped (missed by more than 15 min) | dropped (stale after
--               quiet hours, or no longer relevant when its time came)
--   dedupe_key  identity of a generated reminder (kind, entity, moment): re-syncing never creates
--               the same reminder twice, and a delivered one is never generated again
--   payload     JSON, e.g. {"route": "/today"}: where a click on the notification leads
ALTER TABLE reminders ADD COLUMN kind TEXT NOT NULL DEFAULT 'custom';
ALTER TABLE reminders ADD COLUMN status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE reminders ADD COLUMN dedupe_key TEXT;
ALTER TABLE reminders ADD COLUMN payload TEXT NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX idx_reminders_dedupe ON reminders (dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX idx_reminders_status_fire ON reminders (status, fire_at);
