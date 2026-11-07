# AI — Tools & Proposal Protocol

## Principle
- **Read tools** execute immediately (they only read the DB) and return compact JSON.
- **Write tools do not write.** Each `propose_*` call validates its input with zod and appends operations to the **draft proposal** of the current assistant turn. At the end of the turn, the draft becomes an `ai_proposals` row (`status = pending`), and a proposal card is rendered. The user decides.

Tool definitions are generated from zod schemas (`zod-to-json-schema`) so the validation and the JSON schema sent to the model never diverge. Keep the tool count ≤ 20 and descriptions short, because small models get confused by long tool lists.

## Read tools
| tool | args | returns |
|---|---|---|
| `get_overview` | — | level, XP, streak, counts, today summary |
| `list_goals` | `status?`, `area?` | goals with progress, pace, dates |
| `get_goal` | `goalId` | goal + milestones + task stats + linked skills/habits |
| `list_tasks` | `from?`, `to?`, `goalId?`, `status?`, `limit≤100` | tasks (compact) |
| `list_habits` | — | habits + streaks + 30-day completion |
| `list_skill_trees` | — | trees with skills (id, name, level, max, state, prereqs) |
| `get_stats` | `range: '7d'\|'30d'\|'90d'` | aggregates: XP/day, tasks/day, completion rate, active days, focus minutes, mood avg |
| `list_achievements` | `status?` | id, title, criteria summary, progress |
| `search_notes` | `query`, `limit≤10` | titles + paths (+ snippets only if `ai.share_notes_content`) |
| `get_reviews` | `type`, `limit≤8` | review answers (if `ai.share_reviews`) |
| `get_settings_for_planning` | — | capacity, day start, week start, working days if known |

## Proposal (write) tools
Every created entity gets a **temp id** chosen by the model (`"$g1"`, `"$m2"`, `"$s5"`) so later operations in the same proposal can reference it.

| tool | creates operation |
|---|---|
| `propose_create_goal` | `{op:'create_goal', tempId, title, why?, description?, areaName?, size, priority?, startDate?, targetDate?, progressMode, metric?}` |
| `propose_create_milestones` | `{op:'create_milestone', tempId, goalRef, title, dueDate?, order}` ×N |
| `propose_create_tasks` | `{op:'create_task', tempId, title, description?, difficulty, estimateMinutes?, scheduledDate?, scheduledTime?, dueDate?, goalRef?, milestoneRef?, skillRefs?: [{ref, weight?}], parentRef?, recurrence?}` ×N |
| `propose_update_task` | `{op:'update_task', taskId, patch:{…}}` (reschedule, difficulty, goal link, …) |
| `propose_complete_or_cancel_task` | `{op:'set_task_status', taskId, status:'cancelled'}` (the AI may cancel or suggest, but **never completes** tasks for the user) |
| `propose_create_habit` | `{op:'create_habit', tempId, title, kind, target?, schedule, difficulty, goalRef?, skillRef?, reminderTime?}` |
| `propose_create_skill_tree` | `{op:'create_skill_tree', tempId, name, description?, icon?, goalRef?}` |
| `propose_create_skills` | `{op:'create_skill', tempId, treeRef, name, description?, masteryCriteria?, maxLevel?, icon?, resources?: [...]}` ×N, and `{op:'create_skill_edge', fromRef, toRef, requiredLevel?}` ×N |
| `propose_create_achievements` | `{op:'create_achievement', title, description, icon, rarity, category, criteria (DSL), hidden?, xpReward?, goalRef?, skillRef?, treeRef?}` ×N |
| `propose_update_goal` | `{op:'update_goal', goalId, patch}` |
| `propose_create_note` | `{op:'create_note', path, content}` (Markdown; restricted to the app folder) |
| `propose_memory_update` | `{op:'memory_update', add?: string[], remove?: string[]}` |

A `Ref` is either a temp id (`"$x"`) or a real id of an existing entity. Validation checks that refs resolve (temp ids must be created earlier in the same proposal, and real ids must exist), that the skill graph is acyclic, that the DSL is valid, that dates are not in the past (except for `dueDate` edits), and that `areaName` maps to an existing area (case-insensitive) or creates one (an extra op). When validation fails, the tool returns a precise error to the model ("milestoneRef $m9 not defined") so the model can fix it in the same turn.

`icon` must be a lucide icon name. Validate it against the bundled icon list and fall back to a default icon.

## Proposal card UI
- Title and summary (from the model's final message or `propose_*` meta).
- Operations **grouped**: Goal → Milestones → Tasks (grouped by week) → Habits → Skill tree (mini React Flow preview) → Achievements → Notes → Memory.
- Every operation has a checkbox (default on) and an inline **edit** popover with the same form fields as manual creation. Unchecking a parent (e.g. the goal) warns that dependent ops will lose their reference and offers to uncheck them too.
- Counters: "Будет создано: 1 цель, 5 этапов, 12 задач, 2 привычки, 14 навыков, 6 достижений".
- Buttons: **Применить выбранное** (primary), **Попросить изменить** (focus the chat input with "Измени: "), and **Отклонить**.
- After applying: the card collapses to a summary with links to the created entities and an **Отменить применение** button.

## Applying (`src/services/ai/applyProposal.ts`)
1. Re-validate the selected operations against the current DB state (data may have changed since the proposal was made).
2. Topologically order the operations (trees → skills → edges; goals → milestones → tasks).
3. Execute everything in **one transaction**. Map temp ids to real UUIDs. Set `source='ai'` and `proposal_id` on every row.
4. Store `apply_result` = `{ idMap, ops: [{index, status:'applied'|'skipped'|'failed', entityId?, error?}] }`. Set the status to `applied` (all ops) or `partially_applied` (when some were deselected).
5. Emit events (`goal.created`, …) and refresh queries. Vault mirror notes are created by the normal listeners.

## Reverting
"Отменить применение" deletes (soft) the entities in `apply_result` that are **unchanged since application**. Entities the user modified afterwards are listed for confirmation ("Задача X была изменена — тоже удалить?"). Reverting sets the status to `reverted`. XP already earned from AI-created tasks is **not** revoked unless those tasks are deleted, in which case their XP events are reverted.

## Expiry
Pending proposals older than 7 days become `expired`. They can still be viewed and re-validated with "Попробовать применить снова".

## Acceptance criteria
- [ ] Zod schemas are the single source for tool JSON schemas and validation.
- [ ] Temp-id references across operations resolve correctly. Invalid refs produce model-readable errors.
- [ ] Apply is atomic: a failure in any op rolls back everything.
- [ ] Revert works and handles modified entities.
- [ ] Unit tests: a large proposal fixture (goal + 5 milestones + 15 tasks + tree of 12 skills with edges + 6 achievements) applies correctly, the cycle is rejected, and the DSL is validated.
