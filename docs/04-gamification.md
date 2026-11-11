# 04 — Gamification Rules (XP, Levels, Streaks, Penalties, Skills, Cosmetics)

All numbers below are **defaults**. Every one of them is a setting under `gamification.*` (see `features/settings.md`). Implement all formulas as pure functions in `src/domain/gamification/` and cover them with unit tests, including the edge cases listed at the end.

## 1. XP sources

### 1.1 Tasks
Base XP by difficulty:

| difficulty | base XP | UI hint |
|---|---|---|
| trivial | 5 | < 5 min |
| easy | 10 | ~15 min |
| medium | 20 | ~1 h |
| hard | 40 | several hours / unpleasant |
| epic | 80 | a big push, a full day |

`xp_override` replaces the base value when it is set.

Modifiers (multiplicative, applied in this order, and rounded to an integer at the end):
1. **On-time bonus:** `×1.10` if the task has a `due_date` and was completed on or before it.
2. **Streak bonus:** `×(1 + min(globalStreakDays, 30) × 0.005)`, so at most +15%.
3. **Anti-farm diminishing returns:** count the tasks of the same difficulty already completed on that logical day. For `trivial` and `easy`, every task beyond the 10th that day gives `×0.5`, and beyond the 20th gives `×0.25`. Medium and above are never reduced.

Subtasks give XP based on their own difficulty (default `trivial`). The parent gives its own XP independently.

**Unchecking** a completed task sets `reverted_at` on all its XP events (profile and skill shares). Re-checking creates new events, so modifiers are recomputed at that moment.

### 1.2 Skill shares
When a task, habit log, or focus session linked to skills earns XP `X`, each linked skill `s` with weight `w_s` gets `round(X × w_s / Σw)`. The skill share is **in addition to** the profile XP. It is a separate pool and is not subtracted from the profile.

### 1.3 Habits
- `boolean` habit done → base XP by difficulty (same table as tasks).
- `count`/`duration` habit: `base × min(value / target_value, 1)`. A log with `value ≥ 50%` of the target counts as `partial` and still keeps the streak only if the setting `habits.partial_keeps_streak` is on (default **off**).
- **Streak milestones** (per habit): at 7 / 30 / 100 / 365 consecutive occurrences, grant +50 / +200 / +500 / +1500 XP (`reason = streak_bonus`).
- The global streak bonus multiplier also applies.

### 1.4 Goals & milestones
- Milestone completed: `50 × sizeFactor(goal.size)`, where `sizeFactor` is small 1, medium 1.5, large 2, epic 3. A milestone's `xp_reward` overrides this.
- Goal completed: small 100, medium 250, large 500, epic 1000.
- An abandoned goal gives no XP and takes none away.

### 1.5 Other
- Daily review 10 XP, weekly review 40, monthly review 100 (one of each per period).
- Focus: 1 XP per 5 full focused minutes, plus a +5 bonus when a planned session completes without being abandoned. Focus XP goes to the linked task's skills if there are any.
- Achievement unlocked: XP by rarity: common 10, uncommon 25, rare 50, epic 100, legendary 250 (overridable per achievement).
- Manual XP adjustment in Settings creates a `manual` event and is logged.

## 2. Profile levels

XP needed to go from level `L` to `L+1`:

`xpToNext(L) = roundTo5( base × L^exponent )`, with `base = 100` and `exponent = 1.35`.

Examples: L1→2 = 100, L2→3 ≈ 255, L5→6 ≈ 880, L10→11 ≈ 2240, L20→21 ≈ 5705.

`levelFromTotalXp(total)` walks the curve. The UI shows `level`, `xpIntoLevel`, and `xpToNext`. Write a pure function that returns `{ level, xpIntoLevel, xpForNext, progress01 }`, and memoize the cumulative thresholds up to level 200.

**No de-level by default:** displayed level = `max(levelFromTotalXp(total), highestLevelEverReached)` while `gamification.allow_delevel = false`. In that case the XP bar shows `max(0, …)` progress within the highest level. When `allow_delevel = true`, the level is purely derived from total XP.

On a level-up: write a `level_history` row, emit `level.up` with the cosmetics unlocked at that level, and show the overlay.

## 3. Skills

- A skill starts at level 0. XP to go from skill level `k` to `k+1` is `roundTo5(50 × 1.3^k)`: 0→1 = 50, 1→2 = 65, 4→5 ≈ 145, 9→10 ≈ 530. Total to reach 10 is about 2,130 skill XP.
- When `skillLevel == max_level`, the skill is **mastered**. Further XP is still stored and shown as "+N overflow". Mastery emits `skill.mastered`.
- **States** (computed, not stored):
  - `locked`: some prerequisite edge `(from → this)` has `level(from) < required_level`.
  - `available`: unlocked, 0 XP.
  - `in_progress`: unlocked, XP > 0, not mastered.
  - `mastered`.
- XP earned while a skill is locked **is kept** (banked) and counts immediately once the skill unlocks. The UI shows "locked — N XP banked". Users can turn on `skills.strict_locks` to prevent linking tasks to locked skills.
- Tree progress = `Σ min(level_i, max_i) / Σ max_i`.

## 4. Streaks

### 4.1 Global "active day" streak
A logical day is **active** if the user completed at least `streak.min_actions` (default 1) tasks and/or habit logs with status `done`. The current day never breaks the streak until it is closed (day rollover). The streak = number of consecutive active days ending at today (or yesterday, if today is not active yet).

### 4.2 Habit streaks
- `daily` / `weekdays` / `every_n_days`: count consecutive **scheduled** occurrences with status `done` (or `frozen`). Days without a scheduled occurrence don't break or extend the streak.
- `times_per_week`: the streak is counted in **weeks** where the target count was met. The current week can't break the streak until it ends.

### 4.3 Freezes (protect streaks)
- The user earns 1 global freeze token per 7-day global streak, with a maximum of 3 held. Per habit, they earn 1 token per 14-day streak, with a maximum of 2.
- At day close, if a streak would break and a token is available, the token is consumed automatically (when `streak.auto_freeze = true`) and the day/habit log is marked `frozen`. Otherwise the streak resets.
- Freezes are shown in the UI as small snowflake-free "shield" icons (minimal style).

## 5. Penalty modes (`gamification.penalty_mode`)

| mode | behaviour |
|---|---|
| `soft` (**default**) | No XP is ever removed. Streaks can break (freezes help). Unfinished "today" tasks roll over silently. |
| `hard` | Overdue tasks, missed habits, and skill decay take XP away (see below). Streak freezes still work. |
| `custom` | Each penalty below has its own toggle and value. |

Penalty rules (they apply in `hard` mode, or individually in `custom`). All are evaluated **at day close** by the idempotent `DayRollover` (see architecture §6):
1. **Overdue task:** a task with `due_date < closedDate` that is not done/cancelled. On the first closed day after the deadline: `−50%` of its base XP. Each further day: `−10%` of base. The total is capped at `−100%` of base per task. Reason `penalty_overdue`.
2. **Missed habit:** a scheduled occurrence that was not logged and not frozen costs `−50%` of the habit's base XP. Reason `penalty_habit_miss`.
3. **Skill decay:** if a skill got no XP for `skills.decay_after_days` (default 14) days, it loses `2%` of `xpIntoLevel` per day. It **never drops below the start of its current level**, so skill levels never go down. These events use `counts_for_profile = 0` and `reason = skill_decay`.
4. Penalties never push total profile XP below 0.

Every penalty is visible in the XP history with its reason, and the end-of-day summary toast shows "Penalties: −35 XP (2 overdue tasks)".

## 6. Cosmetic unlocks (seeded in `cosmetics`)

| Level | Title (i18n key → RU / EN) | Frame |
|---|---|---|
| 1 | `title.novice` → Новичок / Novice | `frame.thin` |
| 5 | `title.apprentice` → Ученик / Apprentice | `frame.double` |
| 10 | `title.adept` → Адепт / Adept | `frame.orbit_dashed` |
| 15 | `title.specialist` → Специалист / Specialist | — |
| 20 | `title.expert` → Эксперт / Expert | `frame.gradient` |
| 30 | `title.master` → Мастер / Master | `frame.orbit_dot` |
| 40 | `title.grandmaster` → Грандмастер / Grandmaster | — |
| 50 | `title.legend` → Легенда / Legend | `frame.aurora` |

Extra built-in themes and backgrounds unlock at levels 3, 8, 12, and 25 (for example the `ember` theme at Lv 8 and an aurora background at Lv 12). Achievements can grant their own frames and titles. The user can always **disable locking of cosmetics** (`gamification.unlock_all_cosmetics`) if they just want everything.

## 7. Required unit tests (edge cases)
- Level curve: the threshold table matches the expected values. `levelFromTotalXp(0) = 1`. Exact boundaries are handled.
- Uncheck then re-check a task: total XP is unchanged when the conditions are the same, and there are no duplicate events.
- Anti-farm: the 11th trivial task gets half XP, and the 21st gets a quarter.
- Day boundary 04:00: a completion at 01:30 counts for the previous logical date.
- Streaks: weekday schedules ignore weekends. `times_per_week` counts in weeks. A freeze is consumed exactly once.
- `DayRollover` closes 3 missed days at once after the app was off, idempotently (running it twice changes nothing).
- Hard mode: the overdue penalty caps at −100%. Skill decay never drops a level. Total XP is never negative.
- Skill locked/banked XP: the skill unlocks when its prerequisite reaches the required level, and the banked XP gives the correct level.
- Skill DAG cycle detection.

## Implementation notes (M1: §1.1, §2, §4.1)

- **Streak bonus basis.** The multiplier uses the run of active days that ends the day *before* the completion's logical date, so un-checking and re-checking a task (or finishing others the same day) never changes its XP.
- **Anti-farm.** Counted per difficulty among tasks (subtasks included) already finished on that logical day, excluding the task itself; 11th+ trivial/easy ×0.5, 21st+ ×0.25.
- **Rounding.** Modifiers are multiplied, rounded once at the end; a result of 0 writes no XP event.
- **Ledger.** Completing writes one profile event (`reason` = `task` or `subtask`, `meta` holds the multipliers); un-checking sets `reverted_at` on all events of the task; re-checking creates new ones. Deleting a finished task keeps its XP; setting it to "cancelled" reverts it.
- **Levels.** `getLevelInfo` / `detectLevelUp` in `src/domain/gamification/levels.ts`. With `allow_delevel` off the displayed level is `max(derived, highest level in level_history)` and a level is announced only when it exceeds the highest ever reached. A jump over several levels writes one `level_history` row per level.
- **Streak.** Global active-day streak (`streak.min_actions` completed tasks per day); `profile.best_streak` is only ever raised. Freeze tokens arrive with habits (M3).

## Implementation notes (M2: §1.4)

- **Milestones.** `milestoneXp(goal.size, xp_reward)` in `src/domain/gamification/goals.ts` is `round(xp.milestone_base × sizeFactor)` (50 × 1 / 1.5 / 2 / 3 = 50 / 75 / 100 / 150), or the milestone's own `xp_reward` (0 is allowed). One `milestone` ledger event per completion (`source_type = 'milestone'`); un-checking reverts it.
- **Goals.** `goalCompletionXp(goal.size)` reads `xp.goal_completion` (100 / 250 / 500 / 1000). One `goal` event (`source_type = 'goal'`); re-opening reverts it and completing again awards it afresh. Abandoning, pausing and archiving never touch XP; archiving a goal that is completed re-opens it first, which takes its XP back.
- **No multipliers.** The on-time, streak and anti-farm modifiers apply to tasks only. Milestone and goal XP do not count towards the active-day streak (that needs a task or a habit log).
- **Level-ups** from goal or milestone XP go through the same `detectLevelUp` / `level_history` path as task XP (`src/features/gamification/award.ts`).

## Implementation notes (M3: §1.3, §4)

- **Habit XP.** `computeHabitXp` in `src/domain/gamification/habits.ts`: `round(base × share × streakMultiplier)` where `share` is 1 for a boolean habit and `min(value / target, 1)` for count / duration (so a `partial` earns proportionally). The global streak multiplier uses the run that ends the day *before* the log's date, exactly like tasks; anti-farm and the on-time bonus are task-only. One ledger event per log (`reason = 'habit'`, `source_type = 'habit_log'`, `source_id` = the log id, `meta` holds the factors); the ledger date is the day the XP was earned (today), not the backfilled day. Changing a log reverts and re-creates its XP; clearing it reverts everything. Skill shares of a habit wait for M4.
- **Streak milestones.** 7 / 30 / 100 / 365 consecutive occurrences (weeks for `times_per_week`) pay +50 / +200 / +500 / +1500 (`reason = 'streak_bonus'`, same `source_id`). The bonus goes to the log that **completes** the day (week) and makes the run exactly that long, so a backfilled log only gets it when the streak really reaches it there; saving the same counted day again keeps the bonus, un-counting it (clear, skip, a too-small partial) takes it back.
- **Global streak.** Active days now come from finished tasks **plus** `done` habit logs **plus** days a freeze token protected (`day_closures.summary.streakFrozen`). `loadActiveDays` (`features/gamification/streakData.ts`) is the single source for the XP maths, the sidebar and the profile's cached best streak.
- **Freezes (§4.3).** At day close (`features/habits/dayClose.ts`, inside `DayRollover`'s transaction): a habit whose streak would break gets a `frozen` log and spends one of *its* tokens; the global streak spends one of the *profile's* tokens when `streak.auto_freeze` is on. Tokens are earned at the same moment: one per 14 counted occurrences of a habit (max 2 held), one per 7 active days (max 3 held); the earning day must itself have advanced the streak and must not be frozen. A weekly target is judged on the last day of its week. A streak of 0 never spends a token. Catching up several days spends one token per missed day, in order. Penalty rules (§5) are still M9.

## Implementation notes (M4: §1.2, §3)

- **Curve.** `skillXpToNext(k) = max(5, roundTo5(base × growth^k))` with `xp.skill_curve` (`src/domain/skills/levels.ts`); `skillLevelInfo` returns level, XP into the level, XP remaining, progress and, at max level, `mastered` and `overflow`. Total skill XP is `SUM(amount)` over live ledger events with that `skill_id` (never below 0).
- **Effective level.** `computeSkillStatuses` walks skills prerequisites-first. A skill with an unmet prerequisite is `locked`, keeps its XP as `bankedXp` and counts as level 0 for its dependents; once unlocked, the banked XP gives its real level at once. `treeProgress = Σ min(effective level, max) / Σ max`.
- **Shares.** `awardSkillShares` (`features/gamification/skillAward.ts`) splits the XP a source earned by `weight` (`splitSkillShares`), writes one event per skill (`counts_for_profile = 0`, same reason/source as the profile event), and diffs statuses before/after to report level-ups, mastery and unlocks. Tasks use their own links (a subtask without any uses its parent's); a habit log uses `habits.skill_id` for both its XP and its streak bonus; a ticked resource pays `skills.resource_xp` (reason `skill_resource`). Reverting a source reverts the shares.
- **Not in M4.** Focus-session shares (M9) and skill decay (M9).

## Implementation notes (M7: §1.5 focus)

- **Focus XP.** `focusXp(actualMinutes, completed, xp.focus_per_5min)` (`src/domain/focus/rules.ts`) = `per5min` for every five *full* minutes + 5 when the planned time ran out; a session stopped early earns the chunks but no bonus; a session of 0 minutes earns nothing. `actualMinutes` is whole minutes between the stored timestamps, capped at the plan (a timer forgotten overnight is still the planned 25 minutes). One `focus` ledger event per session (`source_type = 'focus_session'`); it goes through the shared `awardProfileXp`, so a focus session can level the player up. Profile XP only: the linked task's skill shares and the "strict" setting arrive with the focus mode in M9.

## Implementation notes (M5: §1.5 achievements, §6)

- **Catalogue.** `src/domain/cosmetics/catalog.ts` lists the 30 cosmetics (8 frames, 10 titles, 8 themes, 4 backgrounds) and how they unlock; migration `0004` seeds the same rows. Levels follow the table above; themes `midnight`/`ember`/`forest`/`mono` unlock at 3/8/12/25, backgrounds `dusk`/`aurora`/`stars` at 3/12/25; `frame.rare` (streak_30), `title.unstoppable` (streak_100), `frame.legendary` (goal_epic) and `title.polymath` (tree_complete) come from achievements.
- **Unlocking.** `syncLevelCosmetics` opens every level-based cosmetic up to the displayed level at start-up and on each `level.up`; the event lists the ids a jump of several levels unlocks (`cosmeticsUnlockedByLevels`), and the overlay names them. `gamification.unlock_all_cosmetics` lifts the locks in the UI without writing anything.
- **Achievement XP.** One `achievement` event per unlock (`source_type = 'achievement'`), paid from `xp.achievement_by_rarity` for built-ins and from the achievement's own `xp_reward` for user and AI ones; it goes through the same level-up path as every other source, so an unlock can itself level the player up and open further achievements. It is never reverted.

## Implementation notes (M9: §5 penalties, §1.5 reviews and focus)

- **Rules.** `penaltyRules(settings)` (`src/domain/gamification/penalties.ts`): `soft` → none; `hard` → all three with the configured values (`penalty.overdue_first_pct` 50, `penalty.overdue_daily_pct` 10, `penalty.habit_miss_pct` 50, `skills.decay_after_days` 14, `skills.decay_daily_pct` 2); `custom` → each rule by its toggle.
- **Overdue.** For each open task with `due_date < closed date`: target = `min(100, first + (daysLate − 1) × daily)` % of its base XP (`xp_override` or the difficulty base), minus what its `task_penalty` events already took. Completing a task later never refunds the penalty; un-checking a task does not touch it.
- **Missed habit.** A scheduled day with no log at all (a skipped day is a log; a frozen one too) costs `pct` of the habit's base XP; a `times_per_week` habit is judged on the last day of its week, one charge per missing log. Backfilling that day reverts the penalty.
- **Decay.** A skill idle for `after` days (last positive, non-decay XP) loses `round(xpIntoLevel × pct)` per closed day, never below the start of its level; mastered skills and skills that never had XP do not decay. `counts_for_profile = 0`.
- **Never below zero.** Profile penalties of one closing are capped at the balance in order (overdue tasks first, then habits).
- **Summary.** `day_closures.summary.penaltyXp` and `penalties` (counts and XP per rule); the end-of-day toast reads "Штрафы: −35 XP" with the details.
- **Reviews.** 10 / 40 / 100 XP (`xp.review`), reason `review`, `source_type = review`, paid on the first save of a period (the row keeps `xp_event_id`).
- **Focus.** A completed session: chunks + 5; a non-strict early stop: chunks only; a strict early stop: nothing (`abandoned`). The XP is also split over the linked task's skills (§1.2).
