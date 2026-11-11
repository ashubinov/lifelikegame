# Feature — Settings (complete list)

Settings are a typed zod schema with defaults: `src/domain/settings/schema.ts`. Storage: the `settings` table (key → JSON). There is a `useSetting(key)` hook and a `setSetting(key, value)` action. Changes apply live.

The UI is a settings page with a left section list and a search box that filters individual settings by label. Each setting has a label, a short description, and a "reset to default" icon when changed.

Implementation (M10): `SettingsPage` keeps the section order in one list (Общие, Внешний вид, Меню и панели, Задачи, Цели, Привычки, Навыки, Календарь, Главная и статистика, Заметки и Obsidian, Итоги и журнал, Фокус, Уведомления, Горячие клавиши, Опыт и уровни, ИИ, Приватность и безопасность, Данные, О программе). The left list is sticky and highlights the section in view; `/settings#<id>` scrolls to a section (`#ai`, `#data`, `#appearance`…). Search matches a row's label, description and hidden keywords (case- and «ё»-insensitive, all words); a section whose title matches shows all its rows; empty sections and the «ничего не нашлось» line are handled in CSS.

## Sections & keys (defaults in parentheses)

### General
- `general.language` (`ru`) — ru / en
- `general.week_start` (`monday`)
- `general.day_start_hour` (4)
- `general.date_format` (`dd.MM.yyyy`), `general.time_format` (`24h`)
- `general.minimize_to_tray` (true), `general.autostart` (false), `general.start_minimized` (true when autostart)
- `general.rerun_onboarding` (action button, M5)
- `profile.animated_avatar` (false) — keep an animated GIF avatar animated (M5)

### Appearance (see design system)
- `appearance.theme_id` (`graphite`), `appearance.mode` (`dark` | `light` | `system`, default `dark`)
  - Every theme has its own colour mode. Picking a theme of the other mode also switches `appearance.mode` (unless it is `system`). With `system`, the selected theme is used when it matches the OS scheme, otherwise `graphite` (dark) or `daylight` (light) is shown.
- `appearance.accent_override` (null), `appearance.font_family` (`Inter`), `appearance.font_size` (14), `appearance.line_height` (1.5)
- `appearance.density` (`default`), `appearance.radius_scale` (1.0)
- `appearance.background` (`{type:'solid'}` | gradient | mesh | particles | image | video, with params), `appearance.glass_opacity` (0.72), `appearance.glass_blur` (16)
- `appearance.motion` (`system` | `full` | `reduced` | `none`, default `system` = follows the OS `prefers-reduced-motion`). `reduced` keeps 80 ms fades and drops movement; `none` removes animation entirely.
- `appearance.celebration` (`subtle`), `appearance.xp_particles` (true), `appearance.sounds` (false), `appearance.sound_volume` (0.5)
- Theme editor (opens a sub-page `/settings/themes`, see design system §3)
- The font field is free text with a list of the fonts Windows 11 ships (no font enumeration; decisions.md). Background types show their own controls (stops/colours, angle, drift; speed, density; file, blur, dim, fit, position, «Экономить энергию»); the glass sliders appear only while a background is drawn. Sounds: switch, volume, «Прослушать».

### Layout
- `layout.sidebar_items` (ordered list with `visible` flags), `layout.sidebar_collapsed` (false), `layout.sidebar_counters` (true)
- `layout.right_panel_width` (360)
- Section «Меню и панели» (M10): the sidebar items editor (grip drag, ↑/↓ buttons, a visibility switch per item; «Настройки» cannot be hidden), collapsed, counters, the right panel width.
- `dashboard.layout` (managed by the dashboard editor): `{ [breakpoint]: [{i, x, y, w, h}] }`, `{}` = the default arrangement
- `dashboard.widgets` (the options of each widget: `today_tasks.limit` 7 / `include_overdue` true, `active_goals.limit` 5, `upcoming.days` 14, `xp_chart.days` 30, `skill_focus.limit` 3, `quote.rotation` `daily`), `dashboard.quotes` (`[]`, the quote widget's own list) — edited in each widget's popover

### Tasks
- `tasks.quick_add_default_date` (`today`), `tasks.rollover` (`move_to_today`), `tasks.daily_capacity_minutes` (360)
- `tasks.default_difficulty` (`easy`), `tasks.show_completed_in_today` (true), `tasks.confirm_delete` (false: undo toast instead)

### Habits
- `habits.backfill_days` (7), `habits.partial_keeps_streak` (false), `streak.auto_freeze` (true; also listed under Gamification)

### Calendar
- `calendar.view` (`week` \| `month` \| `day` \| `agenda`, default `week`), `calendar.visible_start_hour` (7), `calendar.visible_end_hour` (24), `calendar.slot_minutes` (15 \| 30 \| 60, default 30), `calendar.show_weekends` (true), `calendar.show_completed` (true), `calendar.default_duration_minutes` (60), `calendar.show_habits` (false), `calendar.column_width` (0 = fit the window, else 90–800 px per day), `calendar.show_unscheduled` (true)

### Home & stats (M7, docs/features/stats-and-dashboard.md)
- `stats.range` (`{preset:'30d', from:null, to:null}`; presets `7d` / `30d` / `90d` / `year` / `all` / `custom`), `stats.compare` (true), `stats.csv_delimiter` (`semicolon` | `comma`, default `semicolon`: also decimal commas), `stats.share_dimension` (`goal` | `area` | `skill`), `stats.radar_tree` (null = all trees)
- Settings section "Главная и статистика": `stats.compare`, `stats.csv_delimiter`, "reset the home layout"

### Gamification
- `gamification.penalty_mode` (`soft`), plus the custom sub-toggles and values: `penalty.overdue_enabled`, `penalty.overdue_first_pct` (50), `penalty.overdue_daily_pct` (10), `penalty.habit_miss_enabled`, `penalty.habit_miss_pct` (50), `skills.decay_enabled`, `skills.decay_after_days` (14), `skills.decay_daily_pct` (2)
- `gamification.allow_delevel` (false), `gamification.unlock_all_cosmetics` (false)
- `xp.difficulty_base` ({trivial:5, easy:10, medium:20, hard:40, epic:80}), `xp.on_time_bonus` (0.10), `xp.streak_bonus_per_day` (0.005), `xp.streak_bonus_cap_days` (30), `xp.anti_farm_enabled` (true)
- `xp.level_curve` ({base:100, exponent:1.35}), `xp.skill_curve` ({base:50, growth:1.3}), `xp.goal_completion` / `xp.milestone_base` / `xp.review` / `xp.focus_per_5min` / `xp.achievement_by_rarity`
- `streak.min_actions` (1), `streak.auto_freeze` (true)
- `skills.strict_locks` (false), `skills.resource_xp` (10), `skills.view` (`canvas`), `skills.direction` (`TB`), `skills.show_minimap` (true), `skills.selected_tree` (null — the last opened tree)
- **Danger zone:** "Recalculate all XP from history" (recomputes derived caches), "Reset progress" (wipes xp_events, level_history, and achievement unlocks after typing a confirmation word; data such as tasks and goals is kept).

### Notes & Obsidian (see docs/obsidian.md)
- `vault.mode` (`builtin` | `obsidian`), `vault.path`, `vault.app_folder` (`LifeLikeGame`)
- `vault.mirror_goals` (true), `vault.mirror_skills` (true), `vault.mirror_tasks` (false), `vault.mirror_achievements` (false)
- `vault.goals_folder` (`Goals`), `vault.skills_folder` (`Skills`), `vault.notes_folder` (`Notes`), `vault.templates_folder` (`Templates`) — all relative to the app folder
- `vault.daily_folder` (`Journal`), `vault.daily_format` (`YYYY-MM-DD`), `vault.daily_template` (path)
- `vault.graph_scope` (`app_folder` | `entire_vault`), `vault.attachments_folder` (`Attachments`)
- `editor.vim_mode` (false), `editor.live_preview` (true), `editor.spellcheck` (true), `editor.font_family` (mono or sans)
- `notes.mode` (`live`), `notes.sort`, `notes.tree_scope`, `notes.open_tabs`, `notes.active_tab`, `notes.mirror_notice_shown` (internal)
- `graph.*`: `color_by`, `groups` (`{query,color}`), `show_orphans/tasks/tags/attachments/entities`, `repulsion`, `gravity`, `link_distance`, `node_size`, `label_threshold`, `animate`, `local_depth`
- "Open vault in Obsidian" button (`obsidian://open?path=…`)

### Notifications (see notifications doc)
`notifications.task_reminder` (true), `notifications.task_lead_minutes` (10), `notifications.deadline_reminder` (true), `notifications.habit_reminder` (true), `notifications.morning_plan` (true), `notifications.morning_time` (`09:00`), `notifications.evening_review` (true), `notifications.weekly_review` (true), `notifications.streak_at_risk` (true), `notifications.celebrate_when_hidden` (false), `notifications.quiet_hours_enabled` (true), `notifications.quiet_start` (`23:00`), `notifications.quiet_end` (`08:00`). Internal (M9): `notifications.paused_until` (null; the tray pause), `notifications.tray_hint_shown` (false).

### Focus
`focus.length_minutes` (25), `focus.short_break_minutes` (5), `focus.long_break_minutes` (15), `focus.long_break_every` (4), `focus.auto_start_breaks` (false), `focus.sound_at_end` (true), `focus.strict` (false), `focus.ambient_sound` (`off` | `rain` | `cafe` | `white` | `forest` | a custom sound id), `focus.ambient_volume` (0.5), `focus.custom_sounds` (`[]`: `{id, name, file}` of the user's files), `focus.overlay_on_start` (false). Internal (M9): `focus.break` (the running break: `{kind, startedAt, minutes}` or null), `focus.cycle_count` (sessions since the last long break).

### Reviews
`reviews.daily_time` (21:30), `reviews.weekly_day` (`sunday`), `reviews.daily_questions` (list), `reviews.weekly_questions` (list; also used by monthly reviews), `reviews.ai_summary` (true), `reviews.daily_heading` (`""` = the localized "Итоги дня"; the heading of the review section in the daily note). An empty question list means "use the localized built-in questions".

### AI (see docs/ai/)
- Providers list (add/edit/reorder/enable/test/delete), plus a "Add free provider" wizard with presets.
- `ai.fallback_enabled` (true), `ai.temperature` (0.4), `ai.max_output_tokens` (4096), `ai.stream` (true)
- `ai.response_language` (`ru`)
- **Privacy:** `ai.share_notes_content` (false: send only titles), `ai.share_reviews` (true), `ai.share_bio` (true), `ai.show_context_preview` (true: "Что будет отправлено" expandable before sending)
- `ai.memory` editor (what the agent knows about you; stored in `ai_memory`, one fact per line)
- Internal (no UI): `ai.tip_cache` (`{date, text}` of the tip of the day) and `ai.active_conversation` (the conversation left open)
- The AI block also shows the providers list (enable, test, edit, reorder, delete), the "Add provider" wizard and the usage table with "reset counters".
- Usage panel: requests and tokens per provider today and this month, plus current cooldowns.

### Hotkeys
A table of all actions → shortcut, with rebind, reset, and conflict warnings. `hotkeys.bindings` stores only changes (action id → combo, `""` = unbound); the action list and defaults are in `src/domain/hotkeyCatalog.ts`. Global shortcuts show their registration error.

### Privacy & security
- `privacy.app_lock` (false) + PIN set/change, `privacy.lock_after_minutes` (15)
- Logs: open the log folder, clear logs.
- M10: switching the lock on asks for a new PIN twice (4–8 digits); off asks for the current one. Only a PBKDF2 hash goes to the Windows Credential Manager (`app-lock-pin`). «Сменить PIN», «Заблокировать сейчас». The lock screen covers the whole window, suspends in-app hotkeys, and pauses after 5 wrong PINs. «Очистить» deletes rotated log files and empties the current one.

### Data
- Export: full backup `.zip` (DB + assets + optional vault copy) and a JSON export of everything (versioned schema) for portability.
- Import: from the backup zip or JSON (shows a preview of counts, then confirm; this replaces current data after an automatic safety backup).
- Auto-backup: `backup.enabled` (true), `backup.interval_hours` (24), `backup.keep` (14), `backup.folder` (default appData/backups, or the user may choose e.g. a cloud-synced folder).
- Trash: restore or purge soft-deleted items. `trash.auto_purge_days` (30).
- Show data folder in Explorer.
- M10 layout of the section: «Резервная копия» (switch «С заметками», «Создать сейчас», «Сохранить как…»), «Экспорт в JSON», «Восстановление и импорт» (from a .zip / from JSON → a preview dialog with the source date, version and counts → «Заменить данные»), auto-backup switch + interval + keep, the backup folder (choose / reset / open), the 8 latest backups with «Восстановить…», the trash (restore / delete forever per item, «Очистить корзину» with a confirmation), «Хранить в корзине», «Папка данных». The trash auto-purge runs a minute after start; the auto-backup check then and hourly.

### About
Version, check for updates (if the updater is enabled), licenses of open-source packages (generated list), and links to docs.

M10: version and schema version from the `data_paths` command; «Обновления: проверка выключена» (the updater is not shipped); the docs pointer (README.md and docs/ next to the sources); «Показать список» loads `src/assets/licenses.json` lazily, with a filter.
