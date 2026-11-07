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

## Acceptance criteria
- [ ] The avatar crop pipeline works for png/jpg/webp/gif. The stored file is ≤ 200 KB (except animated GIFs).
- [ ] Equipping cosmetics updates the sidebar immediately.
- [ ] Locked cosmetics display their unlock conditions correctly.
- [ ] The onboarding wizard can be completed fully with the keyboard.
