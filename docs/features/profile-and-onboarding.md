# Feature — Profile, Avatar & Onboarding

## Local profile ("account")
There is a single local profile. No password or login screen by default. Optional **app lock** (Settings → Privacy): a PIN, stored as an Argon2 hash computed in Rust, which is requested on launch and after N minutes idle. This only keeps out casual onlookers and is not encryption. Document that in the UI.

## Profile page
- Header card: large avatar with its frame, display name, title (selectable from unlocked titles), level with XP bar, "в игре с 12 марта 2026" (member since), bio.
- **Showcase**: up to 6 pinned achievements.
- **Lifetime stats**: total XP, tasks done, goals completed, best streak, focus hours, skills mastered, notes written, achievements N/M.
- **Cosmetics** tabs: Frames, Titles, Themes, Backgrounds. Each shows unlocked and locked items with their unlock condition ("Откроется на 20 уровне"). Clicking an unlocked item equips it.
- **Level history** mini chart, plus "Next unlock at level X".

## Avatar
- Upload an image (png/jpg/webp/gif), then a crop dialog (circle mask, zoom, pan) using `react-easy-crop`. Save it as a 512×512 webp in `assets/avatars/`. Animated GIFs: keep the first frame unless `profile.animated_avatar` is on, in which case keep the GIF as-is.
- Fallback when there is no image: an initials avatar on a subtle generated gradient (seeded by the name).
- The frame is a separate layer rendered around the avatar (design §11). Sizes: 24 (lists), 32 (sidebar), 96 (profile), 160 (level-up overlay).

## Onboarding wizard (first launch, `profile.onboarding_completed = 0`)
Steps (each skippable, with a progress dots indicator, and Esc → "Skip setup"):
1. **Welcome**: app name, one sentence, "Начать".
2. **You**: name, avatar upload.
3. **Look**: pick a theme (live preview cards), accent color, density.
4. **Notes & Obsidian**: "Use my Obsidian vault" (folder picker → validates that a `.obsidian` folder exists, and warns if not) or "Use built-in vault" (default, in appData). Choose the subfolder name inside the vault (default `LifeLikeGame`).
5. **AI (optional)**: explains the free providers with a short table and links (see `docs/ai/providers.md`), a key input for one provider, and "Test connection". "Сделаю позже" skips it.
6. **First goal (optional)**: if AI is configured, "Расскажи о своих целях" opens the AI goal interview. Otherwise a simple goal form is shown.
7. **Done**: shows the hotkeys cheat sheet (Ctrl+K, N, Ctrl+J, Ctrl+Shift+Space global quick add) → Today.

Onboarding can be re-run from Settings → General.

## Implementation notes (M5)
- The avatar frame is a separate CSS layer (`src/ui/frames.css`) keyed by the cosmetic key; the avatar always reserves room for it, so equipping a frame never shifts the layout. The sidebar footer shows the avatar with its frame, name, `title · Lv N` and links to the profile.
- Avatars: a file (png/jpg/webp/gif, ≤ 20 MB, type checked by magic bytes) → `react-easy-crop` dialog (circle mask, zoom, pan) → 512×512 webp, quality lowered until ≤ 200 KB → Rust `avatar_save` into `assets/avatars/`. An animated GIF keeps its animation only when `profile.animated_avatar` is on.
- Cosmetics tabs show every item; a locked one is disabled and states its condition ("Откроется на 20 уровне", "Откроется за достижение «…»"). Themes equip through `appearance.theme_id`, backgrounds through `appearance.background` (drawn from M10 on). Level-locked themes are also greyed out in Settings → Appearance, the onboarding step and the command palette. Settings → Gamification → "Открыть всё оформление" lifts all locks.
- Lifetime stats come from the same metrics the achievements use. The level-history chart needs at least two entries; "next reward" names what the next level-based unlock holds.
- Onboarding: shown while `profile.onboarding_completed = 0`; every step moves the keyboard focus to its first field or its main button; Enter moves on (on the goal step the first Enter creates the goal), Esc skips and completes. The vault step stores settings only (the folder picker and the `.obsidian` check arrive with M6) and the AI step (M8) lists five free services with links and a key field: "Проверить подключение" lists the models, adds the provider with the best-known model and sends a test prompt; skipping stays one Enter away. If AI is connected, the goal step offers "Расскажи о своих целях", which finishes the wizard and opens the goal interview. The app lock PIN (Settings → Privacy) is M10.

## Acceptance criteria
- [ ] The avatar crop pipeline works for png/jpg/webp/gif. The stored file is ≤ 200 KB (except animated GIFs).
- [ ] Equipping cosmetics updates the sidebar immediately.
- [ ] Locked cosmetics display their unlock conditions correctly.
- [ ] The onboarding wizard can be completed fully with the keyboard.
