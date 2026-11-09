-- 0003 — Habits & calendar (milestone M3).
-- Append-only: never edit this file once it has shipped; add 0004 instead.

-- docs/features/habits.md "Creating a habit" lists a start date, but docs/02-data-model.md had no
-- column for it. Streaks, completion rates and `every_n_days` schedules never look before it.
-- NULL means "the day the habit was created" (the app always writes it for new habits).
ALTER TABLE habits ADD COLUMN start_date TEXT;
