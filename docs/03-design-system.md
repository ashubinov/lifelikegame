# 03 — Design System & Customization Engine

## 1. Aesthetic direction
- **Reference feel:** Linear, Obsidian, Raycast, Arc, Things 3 (dark mode). The UI should feel quiet, precise, and premium.
- **No:** cartoon characters, comic fonts, saturated rainbow palettes, bouncing elements, confetti storms, or pixel art (unless the user deliberately picks a theme like that later).
- **Gamification visuals:** thin progress rings, slim XP bars with a soft inner glow, monochrome line icons, rarity shown with restrained color accents (a thin border plus a faint glow), and a rare subtle shimmer reserved for legendary achievements.
- **Hierarchy through typography and spacing, not color.** Color is reserved for accent, status, and rarity.

## 2. Design tokens (CSS variables on `:root`, switched by theme)
Every token is customizable in the theme editor. Tailwind v4 maps them with `@theme` (for example `--color-bg` → `bg-bg`).

| group | tokens |
|---|---|
| Surfaces | `--bg` (app background), `--bg-elevated` (cards), `--bg-overlay` (popovers/modals), `--bg-sunken` (inputs), `--bg-hover`, `--bg-active` |
| Borders | `--border`, `--border-strong`, `--ring` (focus) |
| Text | `--text`, `--text-muted`, `--text-faint`, `--text-on-accent` |
| Accent | `--accent`, `--accent-hover`, `--accent-soft` (10–15% alpha bg), `--accent-glow` |
| Status | `--success`, `--warning`, `--danger`, `--info` (+ `-soft` variants) |
| Rarity | `--rarity-common` (gray), `--rarity-uncommon` (green), `--rarity-rare` (blue), `--rarity-epic` (violet), `--rarity-legendary` (amber/gold) |
| XP | `--xp-bar-from`, `--xp-bar-to` (gradient), `--xp-glow` |
| Graph | `--graph-node-note`, `--graph-node-daily`, `--graph-node-goal`, `--graph-node-skill`, `--graph-node-task`, `--graph-node-tag`, `--graph-node-attachment`, `--graph-edge`, `--graph-label`. Built-in themes derive them (`src/domain/theme/graphColors.ts`): neutrals (note, daily, attachment, edge, label) are the theme's text colour mixed into `--bg`; goal / skill / task / tag are tints of one OKLCH lightness and chroma that differ only in hue. All are opaque hex. Hover and selection use `--accent`. |
| Shape | `--radius-sm` (6px), `--radius-md` (10px), `--radius-lg` (14px), `--radius-xl` (20px) |
| Elevation | `--shadow-sm`, `--shadow-md`, `--shadow-lg` (soft, low-opacity, slightly tinted by bg) |
| Glass | `--glass-opacity` (0–1), `--glass-blur` (px) — applied to panels when a background image is used |
| Type | `--font-sans`, `--font-mono`, `--font-size-base` (13–16px, default 14), `--line-height` |
| Density | `--space-unit` (3.5 / 4 / 4.5 px for compact / default / comfortable) |
| Motion | `--motion-fast` (120ms), `--motion-base` (200ms), `--motion-slow` (320ms), `--ease` (cubic-bezier(.2,.8,.2,1)) |

A theme is a JSON object `{ id, name, mode, tokens }`, validated by the zod schema `themeDefinitionSchema` (`src/domain/theme/tokens.ts`). Missing tokens inherit from the base theme for that mode (dark base = `graphite`, light base = `daylight`). Token values must be inert (no `;{}<>`, `url(`, `@import`) because they end up in CSS custom properties.

Besides the tokens above, the resolver emits `--motion-distance` (the 4 px page rise; `0px` when motion is reduced or off). The final variables are `base < theme < appearance settings`: accent override, font family/size/line height, density (`--space-unit`), radius scale, glass and motion all come from `appearance.*` and are computed by the pure `buildCssVariables` in `src/domain/theme/resolve.ts`.

Tailwind v4 mapping: colour tokens are exposed through `@theme inline` (`--color-bg: var(--bg)` → `bg-bg`, `text-text-muted`, `border-border`). Tokens whose names already match Tailwind namespaces (`--radius-*`, `--shadow-*`, `--font-*`) are declared in `@theme static`, so `rounded-md`, `shadow-lg` and `font-sans` read the live variable too.

## 3. Built-in themes (all must pass WCAG AA for text)
`src/domain/theme/builtin.test.ts` enforces ≥ 4.5:1 for `text`, `text-muted` and `text-faint` on every surface (`bg`, `bg-elevated`, `bg-overlay`, `bg-sunken`), `text`/`text-muted` on hover/active surfaces, `text-on-accent` on the accent, the accent and status colours as text, and ≥ 3:1 for the focus ring and rarity colours. `high-contrast` additionally reaches AAA (≥ 7:1) for body text and strong borders. Since M5 four themes are level-gated (docs/04 §6): `midnight` at level 3, `ember` 8, `forest` 12, `mono` 25. `graphite`, `paper`, `daylight` and `high-contrast` are never locked, and a theme already in use stays selectable.
| id | mode | description |
|---|---|---|
| `graphite` (default) | dark | neutral near-black (#0E0F11 bg, #16181C cards), soft violet-blue accent (#7C8CFF) |
| `midnight` | dark | deep navy surfaces, cyan accent |
| `forest` | dark | dark green-gray surfaces, sage/emerald accent |
| `ember` | dark | warm charcoal, amber accent |
| `mono` | dark | pure grayscale, white accent: ultra minimal |
| `paper` | light | warm off-white, ink-blue accent |
| `daylight` | light | cool white, indigo accent |
| `high-contrast` | dark | accessibility theme |

Users can duplicate any theme, edit every token in the **Theme editor** (live preview), and export or import themes as `.json` files.

Theme editor (M10): Settings → Внешний вид → «Редактор тем» opens `/settings/themes`. Built-in themes are read-only; «Создать копию для правки» makes `user-<uuid>` with every token filled in (`src/domain/theme/userThemes.ts`). Every token is a field (hex colours get a colour picker); edits preview at once in a sample card drawn with scoped CSS variables and are saved 400 ms after the last change (the app restyles live when the theme is in use). A banner lists WCAG AA failures of the key pairs (text on surfaces, text on accent, accent and ring on bg) — a warning, not a block. Files: `{"format":"lifelikegame-theme","version":1,"theme":{…}}`; a bare theme object imports too, always under a new id. User themes are rows of the `themes` table, loaded into memory at start (no flash of the default theme).

## 4. Typography
- Bundle **Inter** (variable) and **JetBrains Mono** locally (woff2 in `src/assets/fonts`, only the `latin` and `cyrillic` subsets, loaded on demand through `unicode-range`; the SIL OFL licences sit next to the files). They are registered as `Inter Variable` and `JetBrains Mono Variable`. Users can choose any installed system font in the settings (list it through a Rust command that enumerates system fonts, with a free-text fallback); the chosen family is sanitised and put in front of the bundled stack.
- Scale: 12 / 13 / 14 / 16 / 20 / 24 / 32. Headings are semibold, never bold-black. Numbers in stats use `font-variant-numeric: tabular-nums`.

## 5. App shell layout
```
┌ custom title bar (32px): app icon · breadcrumb/page title · ··· · search (Ctrl+K) · AI toggle · window buttons ┐
├──────────┬───────────────────────────────────────────────────────────────┬───────────────┤
│ Sidebar  │ Main content (max-width per page, centered, or full for graph)│ Right panel   │
│ 220px    │                                                               │ (AI agent /   │
│ (collap- │                                                               │ details), 360 │
│ sible to │                                                               │ px, resizable,│
│ 56px)    │                                                               │ toggle Ctrl+J │
│ nav items│                                                               │               │
│ ...      │                                                               │               │
│ ──────── │                                                               │               │
│ avatar + │                                                               │               │
│ Lv + XP  │                                                               │               │
│ bar      │                                                               │               │
└──────────┴───────────────────────────────────────────────────────────────┴───────────────┘
```
- Sidebar items: icon + label, with optional counters (today's remaining tasks, due habits). The order and visibility of items are configurable in Settings → «Меню и панели» (drag the grip or use the arrow buttons; a switch per item; «Настройки» can be moved but not hidden).
- The sidebar footer shows the avatar with its frame, name, title, "Lv 12", and a slim XP bar ("1 240 / 2 000 XP" on hover).
- Pages animate in with a 150 ms fade plus a 4 px rise, and nothing else.

## 6. Components (`src/ui/`)
Implement these with Radix primitives and style them only with tokens (`Slider` is a token-styled native range input that commits on release or 300 ms after the last key, M10):
Button (primary/secondary/ghost/danger, sizes sm/md), IconButton, Input, Textarea, Select, Combobox (with create option), Checkbox (round for tasks, with a satisfying but subtle check animation), Switch, Slider, Tabs, SegmentedControl, Dialog, Sheet (side panel), Popover, Tooltip, DropdownMenu, ContextMenu, Toast (sonner-style stack, bottom-right), CommandPalette (`cmdk`), DatePicker (small, keyboard-friendly, natural language "завтра", "пт", "через 3 дня"), ColorPicker (presets + hex + alpha), IconPicker (lucide search), EmojiPicker (optional), ProgressBar, ProgressRing, XPBar, Badge, RarityBadge, Avatar (with frame layer), Card, EmptyState (thin line illustration + hint + action), Kbd (shortcut chip), Skeleton, ResizablePanel, DragHandle.

## 7. Gamification visuals (the important part)
- **XP gain:** when a task is checked, a small "+25 XP" label floats up from the checkbox (300 ms, fades). The sidebar XP bar fills smoothly. When the profile setting "XP particles" is on (default on, subtle), 3–5 tiny dots travel to the bar.
- **Level up:** a centered overlay with blurred backdrop, the number animating from N to N+1, a thin ring burst in the accent color, the unlocked cosmetics listed, and one "Continue" button. It auto-dismisses after 4 s. Intensity options: off / subtle (default) / full.
- **Achievement unlock:** a toast at the bottom-right with the icon in a rarity-colored ring, title, rarity label, and "+XP". Legendary achievements get a soft shimmer sweep. Clicking it opens the achievement.
- **Skill level-up:** a toast plus a pulse on the node in the skill tree the next time the user opens it.
- **Streak:** a flame-free indicator by default (a thin "🔥" variant is available in settings). The default is a small "N days" chip with a rising-bar icon.
- **Sounds:** off by default. When on: a soft click on check, a gentle chime on level-up (bundle 3–4 short, tasteful sound files; volume slider). Implemented (M10) as four short Web Audio syntheses instead of files (`src/services/uiSounds.ts`: check, level-up, achievement, goal), played by `SoundEffects` from the bus; Settings has a volume slider and «Прослушать».

## 8. Background & "environment"
Settings → Appearance → Background:
- **Solid** (uses `--bg`).
- **Gradient**: 2–4 color stops, angle, optional slow animated drift.
- **Mesh / aurora**: subtle animated blurred blobs (canvas/CSS, GPU-friendly, paused when the window is hidden, capped at 30 fps).
- **Particles**: sparse slow dots/stars, with density and speed sliders.
- **Image**: user file (copied into `assets/backgrounds/`) with blur 0–40 px, dim 0–80%, and position/fit settings.
- **Video**: a looped muted mp4/webm, with the same blur and dim. It pauses when the window is unfocused if "save power" is on.
When a background other than solid is active, panels use the glass tokens (`backdrop-filter: blur(var(--glass-blur))` with `--bg-elevated` at `--glass-opacity`).

Implementation (M10): `src/ui/theme/AppBackground.tsx` draws the layer (fixed, behind the shell) from the pure geometry in `src/domain/theme/background.ts`; it sets `html[data-backdrop="on"]` while something is drawn (an image/video type without a file draws nothing), and `index.css` then makes `.glass-surface` (title bar, sidebar, main area) and `.glass-surface-raised` (right panel) translucent with `color-mix(… var(--glass-opacity) …)` + `backdrop-filter`. Canvas effects run at half resolution, at most 30 fps, stop while the document is hidden and draw a single still frame unless motion is `full`; the gradient drift is a 40 s CSS animation, off unless motion is `full`. Media files are copied by the `background_save` command (png, jpg, webp, avif, mp4, webm; ≤ 120 MB) and played from a blob URL; a video pauses while the window is unfocused when «Экономить энергию» is on.

## 9. Customization engine — everything is configurable
`src/ui/theme/ThemeProvider.tsx` reads `appearance.*` settings and writes CSS variables to `document.documentElement`. Changes apply live without a reload.

Configurable surface (each entry maps to a settings key, see `features/settings.md`):
- theme, accent color override, light/dark/system mode, font family/size/line-height, density, corner radius scale, glass opacity/blur, background (above);
- sidebar: collapsed by default, item order and visibility, show counters;
- dashboard: widget set, positions, and sizes (react-grid-layout, saved per-breakpoint);
- motion: full / reduced / none; celebration intensity; XP particles on/off; sounds on/off + volume;
- per-page view options (list/board, grouping, sorting, show completed, compact rows);
- date format, time format 12/24h, week start, day start hour;
- language (ru/en);
- hotkeys (rebindable, conflict detection).

## 10. Iconography & illustrations
- **lucide-react** only, stroke width 1.75, sizes 14/16/20.
- Empty states use thin monochrome line illustrations (simple SVGs drawn with tokens), never colorful clipart.
- Achievement icons are lucide icons inside a rarity ring, or a custom SVG uploaded by the user.

## 11. Avatar frames (cosmetics)
Frames are CSS/SVG rings around the avatar, unlocked by level or achievement. Examples: thin solid ring (Lv1), double ring (Lv5), dashed orbit (Lv10), gradient ring (Lv20), rotating subtle orbit dot (Lv30), rarity-colored rings from specific achievements, and an animated aurora ring for Lv50. All stay subtle and elegant.

## 12. Responsiveness
Minimum window size 960×600. Below 1200 px wide, the right panel overlays content instead of pushing it. The sidebar auto-collapses below 1100 px.
