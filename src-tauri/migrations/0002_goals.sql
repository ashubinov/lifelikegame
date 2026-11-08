-- 0002 — Goals, milestones, areas (milestone M2).
-- Append-only: never edit this file once it has shipped; add 0003 instead.

-- docs/features/goals.md "Progress modes": a goal can average its sub-goals into its own
-- progress (`goal.include_subgoals`). Off by default.
ALTER TABLE goals ADD COLUMN include_subgoals INTEGER NOT NULL DEFAULT 0
  CHECK (include_subgoals IN (0, 1));

-- docs/features/goals.md "Areas": seeded, then fully editable, deletable and reorderable.
-- The names are stored as plain text (user data, not UI strings), in the default UI language.
INSERT INTO areas (id, name, color, icon, sort_order) VALUES
  ('019a0000-0000-7000-8000-000000000001', 'Здоровье',    '#4fb8a5', 'heart-pulse',    1),
  ('019a0000-0000-7000-8000-000000000002', 'Карьера',     '#6b8afd', 'briefcase',      2),
  ('019a0000-0000-7000-8000-000000000003', 'Обучение',    '#a073d8', 'graduation-cap', 3),
  ('019a0000-0000-7000-8000-000000000004', 'Финансы',     '#d6a84a', 'wallet',         4),
  ('019a0000-0000-7000-8000-000000000005', 'Отношения',   '#d9667a', 'users',          5),
  ('019a0000-0000-7000-8000-000000000006', 'Разум/Хобби', '#7bbf6a', 'lightbulb',      6);
