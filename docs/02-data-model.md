# 02 — Data Model (SQLite)

Conventions:
- `id` is `TEXT` UUID v7 unless noted.
- `*_at` columns are ISO-8601 UTC `TEXT`. `*_date` columns are a local logical date `TEXT 'YYYY-MM-DD'`.
- Every table has `created_at` and `updated_at`. Soft-deletable tables have `deleted_at` (nullable).
- `JSON` means `TEXT` that holds JSON, validated with zod on read and write.
- Foreign keys use `ON DELETE` rules as listed. Soft deletes do not cascade automatically: repositories hide children of soft-deleted parents.
- Add indexes on every FK column and on the columns used in filters (`scheduled_date`, `status`, `due_date`, `date`, `created_at`).

The column lists below are the contract. Implement them in `0001_init.sql` (and later migrations per milestone).

---

## Profile & settings

### `profile` (exactly one row, id = `'me'`)
| column | type | notes |
|---|---|---|
| id | TEXT PK | `'me'` |
| display_name | TEXT | |
| avatar_path | TEXT NULL | relative to appData `assets/avatars/` |
| avatar_frame_id | TEXT NULL | FK → cosmetics.id (type frame) |
| title_id | TEXT NULL | FK → cosmetics.id (type title) |
| bio | TEXT NULL | short "about me" (also fed to AI if allowed) |
| showcase_achievement_ids | JSON | array of up to 6 achievement ids pinned on profile |
| freeze_tokens | INTEGER DEFAULT 0 | global streak freezes held (max 3, see gamification §4.3) |
| best_streak | INTEGER DEFAULT 0 | cached best global streak (recomputable from activity) |
| onboarding_completed | INTEGER 0/1 | |
| created_at, updated_at | | |

Level and total XP are **not stored here**. They are derived from `xp_events` and cached in memory or a view (see gamification).

### `settings`
| column | type | notes |
|---|---|---|
| key | TEXT PK | dotted key, e.g. `appearance.theme_id` |
| value | JSON | |
| updated_at | | |

A full typed settings schema lives in `src/domain/settings/schema.ts` (zod with defaults). Unknown keys are ignored and missing keys fall back to defaults. See `docs/features/settings.md` for the complete list.

### `themes`
| id | name | is_builtin 0/1 | tokens JSON (see design system) | created_at, updated_at |

### `day_closures`
| date TEXT PK | closed_at | summary JSON (tasks done, xp, penalties applied) |

`summary` = `{tasksDone, xpEarned, rolledOver, penaltyXp, habitsDone, habitsFrozen, streakFrozen, freezesEarned}`; a day with `streakFrozen = true` counts as an active day of the global streak.

---

## Life areas, goals, milestones

### `areas` (life areas: Health, Career, Learning, Finance, Relationships, Mind, …; user-editable, seeded)
| id | name | color | icon (lucide name) | sort_order | archived_at NULL | created_at, updated_at |

Migration `0002_goals` seeds six areas with fixed ids: Здоровье, Карьера, Обучение, Финансы, Отношения, Разум/Хобби. The names are stored text in the default UI language and the user can rename them. Deleting an area removes the row; its goals keep existing with `area_id = NULL`.

### `goals`
| column | type | notes |
|---|---|---|
| id | TEXT PK | |
| parent_goal_id | TEXT NULL FK → goals.id ON DELETE SET NULL | sub-goals |
| area_id | TEXT NULL FK → areas.id | |
| title | TEXT NOT NULL | |
| description | TEXT NULL | markdown |
| why | TEXT NULL | motivation, shown on hard days |
| status | TEXT | `active` \| `paused` \| `completed` \| `abandoned` \| `archived` |
| priority | INTEGER | 0 low … 3 critical |
| size | TEXT | `small` \| `medium` \| `large` \| `epic` (affects completion XP) |
| progress_mode | TEXT | `tasks` (default: done/total weighted) \| `milestones` \| `metric` \| `manual` |
| metric_unit | TEXT NULL | e.g. "km", "pages", "$" |
| metric_start, metric_target, metric_current | REAL NULL | for `metric` mode |
| manual_progress | REAL NULL | 0..1 for `manual` mode |
| include_subgoals | INTEGER 0/1 DEFAULT 0 | average the sub-goals into this goal's progress (added by migration `0002_goals`) |
| start_date | TEXT NULL | |
| target_date | TEXT NULL | deadline |
| completed_at | TEXT NULL | |
| color, icon | TEXT NULL | |
| note_path | TEXT NULL | mirror note in vault |
| source | TEXT | `user` \| `ai` |
| proposal_id | TEXT NULL | AI proposal that created it |
| sort_order | REAL | fractional ordering |
| created_at, updated_at, deleted_at | | |

### `goal_metric_logs` (for metric-mode goals; feeds charts)
| id | goal_id FK CASCADE | value REAL | note | logged_at |

### `milestones`
| id | goal_id FK → goals CASCADE | title | description | sort_order | status `open`/`done` | due_date NULL | completed_at NULL | xp_reward INTEGER NULL (override) | created_at, updated_at, deleted_at |

### `goal_skills` (which skills a goal develops)
| goal_id FK | skill_id FK | PK(goal_id, skill_id) |

---

## Tasks

### `tasks`
| column | type | notes |
|---|---|---|
| id | TEXT PK | |
| parent_task_id | TEXT NULL FK → tasks CASCADE | subtasks (max depth 2 in UI) |
| goal_id | TEXT NULL FK → goals SET NULL | |
| milestone_id | TEXT NULL FK → milestones SET NULL | |
| habit_id | TEXT NULL | reserved; habits are logged separately (not used as tasks in v1) |
| title | TEXT NOT NULL | |
| description | TEXT NULL | markdown |
| status | TEXT | `todo` \| `in_progress` \| `done` \| `cancelled` |
| priority | INTEGER 0..3 | |
| difficulty | TEXT | `trivial` \| `easy` \| `medium` \| `hard` \| `epic` → base XP |
| xp_override | INTEGER NULL | manual XP value |
| estimate_minutes | INTEGER NULL | |
| scheduled_date | TEXT NULL | the day it is planned for ("Today" list = scheduled_date == today) |
| scheduled_time | TEXT NULL | `HH:mm` → shows in calendar time grid |
| duration_minutes | INTEGER NULL | calendar block length |
| due_date | TEXT NULL | hard deadline (may differ from scheduled_date) |
| recurrence | JSON NULL | set on a series **template** only (hidden from every list): `{freq, interval, byWeekday?, byMonthDay?, until?, count?, mode, generatedThrough?}` — see features/today-and-tasks.md |
| recurrence_parent_id | TEXT NULL | instance → template task |
| completed_at | TEXT NULL | |
| completed_date | TEXT NULL | logical date of completion |
| rollover_count | INTEGER DEFAULT 0 | how many times it was moved to next day |
| source | TEXT | `user` \| `ai` \| `recurrence` |
| proposal_id | TEXT NULL | |
| note_path | TEXT NULL | |
| sort_order | REAL | order within its list/day |
| created_at, updated_at, deleted_at | | |

### `task_skills`
| task_id FK CASCADE | skill_id FK CASCADE | weight REAL DEFAULT 1 | PK(task_id, skill_id) |
The task's XP is split between its skills proportionally to `weight`.

### `tags` / `task_tags` / `goal_tags`
`tags(id, name UNIQUE COLLATE NOCASE, color)`. Join tables have a composite PK.

---

## Habits

### `habits`
| column | type | notes |
|---|---|---|
| id | TEXT PK | |
| title | TEXT | |
| description | TEXT NULL | |
| kind | TEXT | `boolean` (done/not done) \| `count` (e.g. 8 glasses) \| `duration` (minutes) |
| target_value | REAL DEFAULT 1 | count/minutes needed per occurrence |
| schedule | JSON | `{type:'daily'}` \| `{type:'weekdays', days:[1..7]}` \| `{type:'times_per_week', n}` \| `{type:'every_n_days', n, anchor_date}` |
| difficulty | TEXT | same scale as tasks |
| goal_id | TEXT NULL FK | |
| skill_id | TEXT NULL FK | |
| reminder_time | TEXT NULL | `HH:mm` |
| color, icon | | |
| freeze_tokens | INTEGER DEFAULT 0 | per-habit streak freezes (see gamification) |
| start_date | TEXT NULL | first day the habit is expected (added by migration `0003_habits`; NULL = the day it was created) |
| active | INTEGER 0/1 | mirrors archiving (0 while `archived_at` is set) |
| source, proposal_id | | |
| sort_order, created_at, updated_at, archived_at, deleted_at | | |

### `habit_logs`
| id | habit_id FK CASCADE | date (logical) | value REAL | status `done` \| `partial` \| `skipped` \| `frozen` | note NULL | created_at | UNIQUE(habit_id, date) |

`frozen` rows are written by the day-close routine (value 0) and cannot be edited by the user. The XP of a log is tied to it through `xp_events(source_type = 'habit_log', source_id = habit_logs.id)`.

---

## Skills

### `skill_trees`
| id | name | description | icon | color | goal_id NULL FK | source | proposal_id | sort_order | created_at, updated_at, deleted_at |

### `skills`
| column | type | notes |
|---|---|---|
| id | TEXT PK | |
| tree_id | TEXT FK → skill_trees CASCADE | |
| name | TEXT | |
| description | TEXT NULL | markdown: what mastery looks like |
| icon, color | TEXT NULL | |
| max_level | INTEGER DEFAULT 10 | |
| tier | INTEGER DEFAULT 0 | depth hint for layout |
| pos_x, pos_y | REAL NULL | manual position override; NULL = auto layout |
| resources | JSON | `[{id?, title, url?, kind:'book'|'course'|'video'|'article'|'other', done:bool}]` — `id` is assigned on first save and ties a ticked resource's XP to it |
| mastery_criteria | TEXT NULL | human-readable "definition of done" |
| note_path | TEXT NULL | |
| source, proposal_id | | |
| created_at, updated_at, deleted_at | | |

Skill XP and level are derived from `xp_events where skill_id = …`.

### `skill_edges` (prerequisites; DAG — reject cycles)
| id | from_skill_id FK CASCADE (prerequisite) | to_skill_id FK CASCADE (dependent) | required_level INTEGER DEFAULT 1 | UNIQUE(from, to) |

---

## XP ledger & levels

### `xp_events` (append-only; never UPDATE amount; revert via `reverted_at` + new compensating logic)
| column | type | notes |
|---|---|---|
| id | TEXT PK | |
| amount | INTEGER | can be negative (penalties) |
| reason | TEXT | `task` \| `subtask` \| `habit` \| `milestone` \| `goal` \| `achievement` \| `review` \| `focus` \| `streak_bonus` \| `penalty_overdue` \| `penalty_habit_miss` \| `skill_decay` \| `manual` \| `proposal` |
| source_type | TEXT NULL | `task`, `habit_log`, `goal`, … |
| source_id | TEXT NULL | |
| skill_id | TEXT NULL | if this XP counts toward a skill (one row per skill share) |
| counts_for_profile | INTEGER 0/1 DEFAULT 1 | skill-only adjustments (decay) set 0 |
| logical_date | TEXT | |
| meta | JSON NULL | multipliers applied, etc. |
| created_at | TEXT | |
| reverted_at | TEXT NULL | set when the source action is undone (e.g. task unchecked) |

Profile total XP = `SUM(amount) WHERE reverted_at IS NULL AND counts_for_profile = 1` (with the "no de-level floor" rule applied in domain code). A task linked to 2 skills creates **one** profile event (`skill_id NULL`, counts_for_profile=1) plus **two** skill-share events (`skill_id = X`, counts_for_profile=0). This keeps profile XP and skill XP independent and easy to sum.

### `level_history`
| id | level INTEGER | reached_at | total_xp_at INTEGER |
Written when a level-up occurs. Used for the "level history" chart. If XP is reverted below the threshold, the row is **not** deleted. Instead the domain decides the displayed level (no de-level by default).

---

## Achievements & cosmetics

### `achievements`
| column | type | notes |
|---|---|---|
| id | TEXT PK | built-ins: `ach_<key>` |
| key | TEXT UNIQUE NULL | stable key for built-ins, e.g. `first_task` |
| title | TEXT | i18n key for built-ins (`ach.first_task.title`) or literal text for user/AI ones |
| description | TEXT | |
| icon | TEXT | lucide icon name or custom svg asset id |
| rarity | TEXT | `common` \| `uncommon` \| `rare` \| `epic` \| `legendary` |
| category | TEXT | `tasks` \| `habits` \| `goals` \| `skills` \| `streaks` \| `notes` \| `focus` \| `reviews` \| `meta` \| `custom` |
| criteria | JSON | Achievement DSL (see features/achievements.md) |
| hidden | INTEGER 0/1 | shows as "???" until unlocked |
| xp_reward | INTEGER | reward of user and AI achievements; built-ins pay `xp.achievement_by_rarity` and ignore it |
| reward_cosmetic_id | TEXT NULL FK → cosmetics | |
| goal_id, skill_id, tree_id | TEXT NULL | context links (AI-made ones usually set these) |
| source | TEXT | `builtin` \| `user` \| `ai` |
| proposal_id | TEXT NULL | |
| progress_current, progress_target | REAL NULL | cached for progress bars |
| unlocked_at | TEXT NULL | |
| created_at, updated_at, deleted_at | | |

### `cosmetics`
Seeded by migration `0004_achievements` (30 rows, `id` = `key`; mirrored by `src/domain/cosmetics/catalog.ts`, a test keeps them identical). The built-in achievements are *not* in a migration: `builtin.ts` writes them at start-up.

| id | type `frame` \| `title` \| `theme` \| `background` \| `accent` | key UNIQUE | name (i18n key) | asset JSON (CSS/gradient/svg params) | unlock JSON `{type:'level', gte:N}` \| `{type:'achievement', id}` \| `{type:'default'}` | unlocked_at NULL |

---

## Notes index (files on disk are the source of truth for content)

### `notes`
| id | path TEXT UNIQUE (relative to vault root, forward slashes) | title | kind `note` \| `daily` \| `entity_mirror` | entity_type NULL (`goal` \| `skill` \| `skill_tree` for mirrors) | entity_id NULL | frontmatter JSON | content_hash | word_count | file_mtime | created_at, updated_at, deleted_at | origin `app` \| `import` \| `external` (added by `0005_notes`) |

`origin` says where the row came from: `app` = created in LifeLikeGame, `import` = found by the first scan of an existing vault (so a big Obsidian vault does not unlock "write 10 notes" at once), `external` = appeared on disk later. Only `kind = 'note'` rows with `origin != 'import'` count for the achievements metrics. The index is a mirror of the files: when a file disappears its row is deleted (`note_links`/`note_tags` cascade); `deleted_at` is unused by the vault indexer.

### `note_links`
| id | from_note_id FK CASCADE | target_raw TEXT (as written: `Page#Heading|alias`) | to_note_id NULL FK SET NULL | kind `wikilink` \| `markdown` \| `embed` |

### `note_tags`
| note_id FK CASCADE | tag TEXT | PK(note_id, tag) |

### `notes_fts` (FTS5 virtual table, `tokenize = 'unicode61 remove_diacritics 2'` for RU/EN)
| path | title | body | — kept in sync by the indexer (delete + insert on change) |

Known limitation (verified in `tests/db/migrations.test.ts`): `unicode61` folds case for Cyrillic and strips Latin diacritics, but it does **not** fold Cyrillic `ё`/`е`. The indexer must therefore normalise `ё→е` (and `Ё→Е`) in the title/body it inserts **and** in every search query, otherwise searching "еж" will not find "ёж".

### `entity_links` (generic links between any entities, e.g. note ↔ goal)
| id | from_type | from_id | to_type | to_id | relation TEXT DEFAULT 'related' | created_at |

---

## Reviews, journal, focus

### `reviews`
| id | type `daily` \| `weekly` \| `monthly` | period_start | period_end | mood 1..5 NULL | energy 1..5 NULL | answers JSON (question key → text) | top3_next JSON | ai_summary TEXT NULL | note_path NULL | xp_event_id NULL | created_at, updated_at | UNIQUE(type, period_start) |

Written by `features/reviews` (M9). `answers` keys are built-in question ids (`went_well`, `main_win`, …) or `q:<question text>` for the user's own questions; `top3_next` is `[{"taskId": "…" | null, "title": "…"}]`; `xp_event_id` is the review XP event of the period (set once, so editing never pays again); `note_path` is the note the section was written to.

### `focus_sessions`
| id | task_id NULL FK SET NULL | skill_id NULL | planned_minutes | started_at | ended_at NULL | actual_minutes | completed 0/1 | interrupted_reason NULL |

A row with `ended_at IS NULL` is the session that is running right now (at most one). Both ends are timestamps, so the timer never drifts. `actual_minutes` is whole minutes and never exceeds `planned_minutes`; `completed = 1` means the planned time ran out, `interrupted_reason = 'stopped'` that the user stopped early, `'abandoned'` that they stopped early with `focus.strict` on (no XP, M9). Written by `features/focus` (M7); read by the Stats page (focus hours, time by goal / area / skill) and the focus achievements.

---

## Reminders & activity

### `reminders`
| id | entity_type `task` \| `habit` \| `review` \| `custom` | entity_id NULL | title | body | fire_at (UTC) | repeat JSON NULL | delivered_at NULL | snoozed_until NULL | created_at | kind (`0007`) | status (`0007`) | dedupe_key (`0007`, unique) | payload JSON (`0007`) |

Migration `0007_reminders` (M9) adds what the scheduler needs: `kind` (`task_time` \| `deadline` \| `habit` \| `morning_plan` \| `evening_review` \| `weekly_review` \| `streak_risk` \| `custom`), `status` (`pending` \| `delivered` \| `skipped` — missed by more than 15 minutes \| `dropped` — stale after quiet hours or no longer relevant), `dedupe_key` (identity of a generated reminder, so planning again never duplicates one and a delivered one is never generated again) and `payload` (`{"route", "staleAt", "date"}`). `title` / `body` hold the text that was shown. Handled rows are pruned after a week.

### `activity_log`
| id | type (DomainEvent type) | payload JSON | logical_date | created_at |
Used for stats and the achievement engine. Retain forever: it is small.

Besides the bus events (`installActivityLog`), DayRollover writes one `goal.progress_snapshot` row per closed day (since M7): `payload = {"goals": {"<goalId>": 0.375, …}}` — the progress (0..1) of every open goal, `logical_date` = the closed day. When several days are closed at once (after a long absence) only the newest gets one. The Stats chart "Goal progress over time" reads these rows.

---

## AI

### `ai_providers`
| id | name | kind `openai_compatible` \| `gemini_native` | base_url | model | enabled 0/1 | priority INTEGER (lower = first) | supports_tools 0/1 | supports_json 0/1 | context_tokens INTEGER | rpm_limit NULL | rpd_limit NULL | tpm_limit NULL | extra_headers JSON | key_ref TEXT (keyring account name; key itself never stored) | cooldown_until NULL | created_at, updated_at |

### `ai_usage`
| id | provider_id | model | started_at | latency_ms | tokens_in | tokens_out | status `ok` \| error code | logical_date |
Used for local rate-limit accounting (RPM/RPD) and the usage panel.

### `ai_conversations`
| id | title | context_type NULL (`goal`, `skill_tree`, `review`, `day_plan`) | context_id NULL | created_at, updated_at, archived_at | mode TEXT (`chat`, `goal_interview`, …; added by `0006_ai`, default `chat`) |

### `ai_messages`
| id | conversation_id FK CASCADE | role `user` \| `assistant` \| `tool` \| `system_note` | content TEXT | tool_calls JSON NULL | tool_call_id NULL | provider_id NULL | proposal_id NULL | created_at | model TEXT NULL | prompt_version INTEGER NULL (both added by `0006_ai`) |

A `system_note` row is a note for the user ("switched to Groq"); it is never sent to a model.

A `system_note` row holds JSON, e.g. `{"kind":"switch","from":"Gemini","to":"Groq","reason":"rate_limited"}`.

### `ai_proposals`
| id | conversation_id FK | title | summary | status `pending` \| `applied` \| `partially_applied` \| `rejected` \| `reverted` \| `expired` | operations JSON (array of ProposalOperation) | apply_result JSON NULL (temp-id → real-id map, per-op status) | created_at | applied_at | reverted_at |

### `ai_memory` (single row id='me')
| id | content TEXT (user-editable facts the agent should remember) | updated_at |

---

## Invariants (enforce in repositories/domain, test them)
1. `skill_edges` form a DAG. Reject any insert that would create a cycle.
2. A task's `milestone_id` must belong to the same `goal_id`. The task service enforces it: a milestone picked on its own brings its goal along, changing the goal drops a milestone of another goal, no goal means no milestone.
3. Completing a parent task does not auto-complete its subtasks. Completing all subtasks **suggests** completing the parent (UI hint) and never forces it.
4. `xp_events` rows are never deleted, only reverted, except by a full "reset progress" action in Settings, which wipes them deliberately.
5. Every row created by an AI proposal has `source='ai'` and a `proposal_id` set.
6. `habit_logs` is unique per (habit, date).
7. Dates in `scheduled_date`, `due_date`, and `logical_date` are always logical dates computed with `day_start_hour`.
