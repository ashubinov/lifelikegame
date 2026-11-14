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

On the wire every `title` field is called `titleText` (Gemini drops properties named `title` from function schemas); `runTool` maps it back, and a plain `title` is accepted too. Achievement `criteria` sent as a JSON string, or with a metric name as `type`, is normalised before the DSL check.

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

## Pasted plans
For when the configured providers are not good enough: any chatbot site can produce the plan.
- **Entry points:** the clipboard icon in the AI panel header and «Вставить план из другой нейросети» on the start screen open `PastePlanDialog`.
- **Instruction:** «Скопировать инструкцию» copies `pastePlanPrompt` (`src/services/ai/prompts/pastePlan.ts`): today, language, daily capacity, the operation formats above, the criteria DSL, and the names + ids of the user's areas, goals, skill trees and skills (nothing else), so a plan can attach to existing items. The user adds the goal at the end and sends it to the site.
- **Format:** `{ "title", "summary", "operations": [ {"op": "create_goal", …}, … ] }`, or a bare array. The JSON may sit in a ```json fence among other text; smart quotes and trailing commas are repaired; `type` is accepted for `op` and `titleText` for `title` (`parsePastedPlan`, `src/domain/ai/pastedPlan.ts`).
- **Checks:** every operation against `operationSchema`, then missing areas are added and the whole list goes through `validateOperationsDetailed` against the database, exactly like a tool call. At most 60 operations.
- **Result:** a new conversation with one assistant message (the summary) and a **pending proposal** — the normal card with selection, editing, apply in one transaction and undo. Nothing is written before the user applies it.
- **Errors** are listed per operation; «Скопировать ошибки для нейросети» copies them in English (`problemsForModel`) for the user to send back to the same chat.

## Acceptance criteria
- [ ] Zod schemas are the single source for tool JSON schemas and validation.
- [ ] Temp-id references across operations resolve correctly. Invalid refs produce model-readable errors.
- [ ] Apply is atomic: a failure in any op rolls back everything.
- [ ] Revert works and handles modified entities.
- [ ] Unit tests: a large proposal fixture (goal + 5 milestones + 15 tasks + tree of 12 skills with edges + 6 achievements) applies correctly, the cycle is rejected, and the DSL is validated.

---

## Implementation notes (M8)

Code: schemas and pure logic in `src/domain/ai/operations.ts` (operations, refs, selection, counters) and `validate.ts` (reference / graph / date / DSL checks); tools in `src/services/ai/tools/` (`readTools.ts`, `proposeTools.ts`, `registry.ts`, `toolsets.ts`); applying in `src/services/ai/applyProposal.ts`; the card in `src/features/ai/components/ProposalCard.tsx`.

**Tools.** JSON schemas come from the zod schemas through zod 4's own `z.toJSONSchema` (no extra dependency). Propose tools take **arrays** (`tasks`, `updates`, `habits`, `skills` + `edges`, `achievements`, `milestones`) so one call carries a whole batch, and an optional `proposalTitle` names the proposal. Numbers sent as strings and `null` for "not set" are accepted. The agent sees only the tools of its mode (never more than 20; free chat gets exactly 20):

| mode | read | propose |
|---|---|---|
| `chat` | overview, goals, goal, tasks, habits, trees, stats, notes search | all twelve |
| `goal_interview` | overview, goals, trees, habits, planning settings, stats | goal, milestones, tasks, habit, tree, skills, achievements, memory |
| `skill_tree_builder` | overview, goals, goal, trees, planning settings | tree, skills, tasks, memory |
| `achievement_designer` | overview, goals, trees, habits, stats, achievements | achievements |
| `day_planner` | overview, tasks, goals, habits, planning settings, reviews, stats | update task, cancel task |
| `goal_analyst` | goal, goals, tasks, habits, trees, stats, planning settings | update task / goal, tasks, habit, cancel |
| `task_breakdown` | tasks, goal, trees, planning settings | tasks, update task |
| `weekly_review` | overview, stats, goals, tasks, habits, reviews, planning settings | tasks, update task / goal, habit, cancel |
| `tip_of_day` | overview, stats | — |

A tool answer is cut at 12 000 characters with a hint to ask for less. `get_reviews` refuses when `ai.share_reviews` is off; `search_notes` returns titles and paths, plus fenced snippets only when `ai.share_notes_content` is on.

**Operations.** The 12 propose tools produce 14 operation kinds: besides the spec's list there is `create_area` (a goal in a life area that does not exist yet brings the area along as its own operation; names match case-insensitively). `tempId` is required for goals, trees and skills (they are referenced) and optional elsewhere. Deviations from the first draft of this document: **a task has no `recurrence`** (repetition is what habits are for; the prompt says so), and the agent can only **cancel** tasks — `set_task_status` accepts nothing but `cancelled`. Icons outside the app's icon sets fall back to a default when applied.

**Validation** (the same function for a tool call, an edit in the card and the re-check before applying; it returns precise English messages such as `milestoneRef $m9 is not defined`): temp ids are unique and defined earlier; a ref has the right kind (a goal where a goal is expected); real ids exist; a task's milestone belongs to its goal; skill prerequisites stay inside one tree and acyclic (existing edges count); dates of new items are not in the past (`dueDate` edits may be); `scheduledTime` needs a date; finished tasks are not edited; achievements parse with the DSL, are not `manual`, and the ids inside the rule follow the same ref rules; a note path is relative, ends in `.md`, has no `..` and no hidden folders; at most 60 operations. A failing call adds nothing to the draft.

**Selection.** In the card every operation has a checkbox. Un-ticking one that others depend on offers to un-tick them too. When a selection is applied: an operation whose **required** ref (milestone → goal, skill → tree, edge → both skills, subtask → parent, an achievement's ids inside its rule) was not applied is skipped; an **optional** ref (a task's goal / milestone / skills, a habit's goal / skill) is dropped and the item is still created without that link.

**Applying.** Before writing, the selected operations are validated again against the data as it is now ("past" means relative to the day the proposal was made). Operations that fail are skipped with the reason. Everything else is written in ONE transaction; any error rolls the lot back and the proposal stays pending. Rows get `source = 'ai'` and `proposal_id`; a goal's area comes from `areaName`; milestones, tasks and habits get default difficulty / order from the settings; a new skill tree layer (`tier`) is computed from its edges. Notes are files: they are written right after the commit through the notes service, each reported as applied or failed. `apply_result` stores the temp-id map, the status per operation, and per created entity a signature (a hash of the fields that matter) and, for updates, the previous values. Status is `applied` when every operation ran, `partially_applied` otherwise. `goal.created`, `task.created`… are emitted after the commit, then `ai.proposal_applied` (counted by the "AI partner" achievement metric).

**Reverting.** "Отменить применение" first shows what would go. Entities whose signature still matches are soft-deleted (a goal's tasks and sub-goals are unlinked like in a normal delete; a created area goes away only if no live goal uses it; a task that was finished loses its XP events together with the task). Entities the user changed since — edited, finished, a habit that was logged, a skill that gained XP, a note edited on disk — are listed and removed only if the person confirms. Updates and cancellations are put back to their previous values; a `memory_update` removes the added facts and restores the removed ones; created notes go to the vault trash. Unlocked achievements keep their XP (unlocks are never reverted).

**Expiry.** At start-up pending proposals older than 7 days become `expired`. They are still shown, and "Попробовать применить снова" validates and applies them like a pending one.
