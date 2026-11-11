# Feature — Notifications, Tray, Autostart & Hotkeys

## Notifications (`tauri-plugin-notification`)
Kinds (each one can be toggled in settings):
| kind | default | when |
|---|---|---|
| Task time reminder | on | at `scheduled_time` − `notifications.task_lead_minutes` (default 10) |
| Deadline reminder | on | at 10:00 on the day before `due_date`, and on the due day |
| Habit reminder | on | at `habit.reminder_time` if not yet logged |
| Morning plan | on | at `notifications.morning_time` (09:00): "На сегодня N задач" |
| Evening review | on | at `reviews.daily_time` |
| Weekly review | on | weekly |
| Streak at risk | on | at 21:00 if today is not active yet and streak ≥ 3 |
| Achievement/level-up when window hidden | off | |

- **Quiet hours** (default 23:00–08:00): notifications are queued and dropped if stale.
- Clicking a notification focuses the app and navigates to the relevant screen (pass a deep-link payload).
- Snooze (10 min / 1 h / tomorrow) through action buttons where Windows supports them. Otherwise snooze lives in an in-app popover.
- The scheduler (`src/services/scheduler.ts`) computes upcoming reminders from tasks, habits, and settings into the `reminders` table whenever relevant data changes. It checks every 30 s and marks rows `delivered_at`. Missed reminders (app was closed) are delivered only if they are < 15 min late. Older ones are skipped silently.

## Tray
- Tray icon (monochrome, adapts to the Windows light/dark taskbar), tooltip "LifeLikeGame — 3 задачи осталось".
- Left click toggles the window. Right-click menu: Открыть · Быстрая задача… · Начать фокус · Пауза уведомлений (1ч / до утра) · Выход.
- When the window is closed with "minimize to tray" on: hide it and show a one-time hint notification the first time.

## Autostart
`tauri-plugin-autostart`, a setting (default off). When on, the app starts minimized to tray (pass the `--minimized` arg).

## Global hotkeys (`tauri-plugin-global-shortcut`, work even when the app is hidden)
- `Ctrl+Shift+Space`: global **Quick Add** window. It opens a small frameless always-on-top window (separate Tauri window `quick-add`) with the same NL parser. Enter saves and closes it.
- `Ctrl+Shift+L`: show/hide the main window.
All rebindable. Registration failures (the shortcut is taken) are shown in settings.

## In-app hotkeys (rebindable, cheat sheet on `?`)
| key | action |
|---|---|
| Ctrl+K | command palette |
| N / Ctrl+N | new task (focus quick-add) |
| Ctrl+J | toggle AI panel |
| Ctrl+D | today's daily note |
| G then T / G / H / C / S / A / N / R / P | go to Today / Goals / Habits / Calendar / Skills / Achievements / Notes / Graph(R) / Profile |
| Ctrl+, | settings |
| Ctrl+Z / Ctrl+Shift+Z | undo / redo |
| F | start/stop focus on the selected task |
| Esc | close panel/dialog |

The hotkey system is a small registry (`src/services/hotkeys.ts`) with scope awareness: shortcuts are disabled inside text inputs unless they use a modifier.

## Acceptance criteria
- [x] Reminders fire at the correct times while the app is in the tray, including after sleep/resume (re-check on resume).
- [x] Quiet hours respected.
- [x] The global quick-add window works from any app and parses NL input.
- [x] Hotkeys can be rebound. Conflicts are detected.

## Implementation notes (M9)

- **Notifications.** Windows toasts through a custom `notify_show` command over `tauri-winrt-notification` (see decisions.md): body click → focus the window and open the reminder's route; buttons «Через 10 мин» / «Через 1 ч» / «Завтра» snooze. Pausing from the tray stores `notifications.paused_until` (1 hour, or until the end of the quiet hours) and holds reminders like quiet hours; Settings → Уведомления shows the pause with «Возобновить».
- **Scheduler.** `src/services/scheduler.ts` + `src/domain/reminders/plan.ts` over the `reminders` table (migration 0007): re-plans on start, after task / habit / review / day / relevant settings changes (debounced) and after a sleep (a tick gap over 2 minutes); delivers every 30 s and on focus / visibility. Rules in decisions.md (2026-11-11).
- **Kinds and texts.** Task time (lead `notifications.task_lead_minutes`), deadline (10:00 the day before and on the day), habit (its reminder time, only if not logged), morning plan (only when there are tasks), evening review (only if not written), weekly review, streak at risk (21:00, streak ≥ 3, nothing done today). Celebrations while hidden (`notifications.celebrate_when_hidden`): level-ups and achievements.
- **Tray.** Menu Открыть · Быстрая задача… · Начать фокус · Пауза уведомлений (1 ч / до утра / возобновить) · Выход; tooltip "LifeLikeGame — 3 задачи осталось", or the focus / break minutes left. The first close into the tray shows a one-time toast.
- **Autostart.** `general.autostart` → `autostart_set`; launched with `--minimized`, the window stays hidden unless `general.start_minimized` is off.
- **Global hotkeys.** Registered in Rust from the bindings (`global.quick_add` Ctrl+Shift+Space, `global.toggle_window` Ctrl+Shift+L); failures are shown next to the binding in Settings → Горячие клавиши.
- **Quick Add window.** `quick-add.html` / `src/quickAdd/`, window label `quick-add` (capability `quick-add.json`). Enter adds, Esc or leaving the window hides it.
- **In-app hotkeys.** Catalog `src/domain/hotkeyCatalog.ts`, registry `src/services/hotkeys.ts` (sequences, scopes), cheat sheet on `?`, rebinding with a recorder (Esc cancels, Backspace unbinds, a bare key waits 0.9 s for a second key), conflict warnings, per-row and global reset. Also: G J → Journal, G X → Stats, «Итоги дня» and «Режим концентрации» (unbound by default).
