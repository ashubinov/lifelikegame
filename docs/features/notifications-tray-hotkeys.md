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
- [ ] Reminders fire at the correct times while the app is in the tray, including after sleep/resume (re-check on resume).
- [ ] Quiet hours respected.
- [ ] The global quick-add window works from any app and parses NL input.
- [ ] Hotkeys can be rebound. Conflicts are detected.
