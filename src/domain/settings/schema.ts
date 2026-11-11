/**
 * The complete, typed settings schema with defaults (docs/features/settings.md).
 *
 * Storage is a flat key → JSON table (`settings`). Each dotted key has its own zod
 * schema and default. Rules:
 *  - unknown keys are ignored;
 *  - missing keys fall back to their default;
 *  - a stored value that no longer validates falls back to its default (and is
 *    reported through `invalidKeys`, so the caller can log it).
 */
import { z } from 'zod';
import { CALENDAR_VIEWS } from '../calendar/mapping';
import { GOAL_SORTS } from '../goals/filter';
import { TIMELINE_ZOOMS } from '../goals/timeline';
import { CSV_DELIMITERS } from '../stats/csv';
import { statsRangeSpecSchema, DEFAULT_RANGE_SPEC } from '../stats/range';
import { SHARE_DIMENSIONS } from '../stats/shares';
import { DEFAULT_WIDGET_SETTINGS, quotesSchema, widgetSettingsSchema } from '../dashboard/widgets';
import { defaultSidebarItems, sidebarItemSchema } from '../nav';
import { MAX_SAVED_VIEWS, savedViewSchema } from '../tasks/filter';

// ---- Reusable field schemas --------------------------------------------------

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected #RRGGBB');
const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm');
const unit = z.number().min(0).max(1);
const difficulty = z.enum(['trivial', 'easy', 'medium', 'hard', 'epic']);
const nonNegativeInt = z.number().int().min(0);

const mediaBackground = {
  path: z.string(),
  blur: z.number().min(0).max(40),
  dim: z.number().min(0).max(80),
  position: z.string(),
  fit: z.enum(['cover', 'contain', 'fill']),
};

export const backgroundSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('solid') }),
  z.object({
    type: z.literal('gradient'),
    stops: z
      .array(z.object({ color: hexColor, position: unit }))
      .min(2)
      .max(4),
    angle: z.number().min(0).max(360),
    animated: z.boolean(),
  }),
  z.object({
    type: z.literal('mesh'),
    colors: z.array(hexColor).min(2).max(5),
    speed: unit,
  }),
  z.object({ type: z.literal('particles'), density: unit, speed: unit }),
  z.object({ type: z.literal('image'), ...mediaBackground }),
  z.object({
    type: z.literal('video'),
    ...mediaBackground,
    pauseWhenUnfocused: z.boolean(),
  }),
]);

export const dashboardLayoutSchema = z.record(
  z.string(),
  z.array(
    z.object({
      i: z.string(),
      x: nonNegativeInt,
      y: nonNegativeInt,
      w: z.number().int().min(1),
      h: z.number().int().min(1),
    }),
  ),
);

// ---- Definitions -------------------------------------------------------------

interface SettingDef<S extends z.ZodType> {
  readonly schema: S;
  readonly default: z.output<S>;
}

function def<S extends z.ZodType>(schema: S, value: z.output<S>): SettingDef<S> {
  return { schema, default: value };
}

const defs = {
  // General
  'general.language': def(z.enum(['ru', 'en']), 'ru'),
  'general.week_start': def(z.enum(['monday', 'sunday', 'saturday']), 'monday'),
  'general.day_start_hour': def(z.number().int().min(0).max(23), 4),
  'general.date_format': def(z.string().min(1), 'dd.MM.yyyy'),
  'general.time_format': def(z.enum(['24h', '12h']), '24h'),
  'general.minimize_to_tray': def(z.boolean(), true),
  'general.autostart': def(z.boolean(), false),
  'general.start_minimized': def(z.boolean(), true),

  // Appearance
  'appearance.theme_id': def(z.string().min(1), 'graphite'),
  'appearance.mode': def(z.enum(['dark', 'light', 'system']), 'dark'),
  'appearance.accent_override': def(hexColor.nullable(), null),
  'appearance.font_family': def(z.string().min(1), 'Inter'),
  'appearance.font_size': def(z.number().min(12).max(18), 14),
  'appearance.line_height': def(z.number().min(1.2).max(2), 1.5),
  'appearance.density': def(z.enum(['compact', 'default', 'comfortable']), 'default'),
  'appearance.radius_scale': def(z.number().min(0).max(2), 1),
  'appearance.background': def(backgroundSchema, { type: 'solid' }),
  'appearance.glass_opacity': def(unit, 0.72),
  'appearance.glass_blur': def(z.number().min(0).max(64), 16),
  'appearance.motion': def(z.enum(['system', 'full', 'reduced', 'none']), 'system'),
  'appearance.celebration': def(z.enum(['off', 'subtle', 'full']), 'subtle'),
  'appearance.xp_particles': def(z.boolean(), true),
  'appearance.sounds': def(z.boolean(), false),
  'appearance.sound_volume': def(unit, 0.5),

  // Layout
  'layout.sidebar_items': def(z.array(sidebarItemSchema), defaultSidebarItems()),
  'layout.sidebar_collapsed': def(z.boolean(), false),
  'layout.sidebar_counters': def(z.boolean(), true),
  'layout.right_panel_width': def(z.number().int().min(280).max(720), 360),
  'dashboard.layout': def(dashboardLayoutSchema, {}),
  // Per-widget options (the small settings popover of each widget) and the quote widget's list.
  'dashboard.widgets': def(widgetSettingsSchema, DEFAULT_WIDGET_SETTINGS),
  'dashboard.quotes': def(quotesSchema, []),

  // Stats page (docs/features/stats-and-dashboard.md)
  'stats.range': def(statsRangeSpecSchema, DEFAULT_RANGE_SPEC),
  'stats.compare': def(z.boolean(), true),
  'stats.csv_delimiter': def(z.enum(CSV_DELIMITERS), 'semicolon'),
  'stats.share_dimension': def(z.enum(SHARE_DIMENSIONS), 'goal'),
  // The skill tree the radar shows; null = the strongest skills of all trees.
  'stats.radar_tree': def(z.string().min(1).nullable(), null),

  // Tasks
  'tasks.quick_add_default_date': def(z.enum(['today', 'none']), 'today'),
  'tasks.rollover': def(z.enum(['move_to_today', 'keep_overdue']), 'move_to_today'),
  'tasks.daily_capacity_minutes': def(z.number().int().min(30).max(1440), 360),
  'tasks.default_difficulty': def(difficulty, 'easy'),
  'tasks.show_completed_in_today': def(z.boolean(), true),
  'tasks.confirm_delete': def(z.boolean(), false),
  'tasks.saved_views': def(z.array(savedViewSchema).max(MAX_SAVED_VIEWS), []),

  // Goals (docs/features/goals.md)
  'goals.view': def(z.enum(['list', 'board', 'timeline']), 'list'),
  'goals.group_by': def(z.enum(['area', 'status']), 'area'),
  'goals.sort': def(z.enum(GOAL_SORTS), 'manual'),
  'goals.timeline_zoom': def(z.enum(TIMELINE_ZOOMS), 'month'),
  'goals.suggest_completion': def(z.boolean(), true),

  // Habits
  'habits.backfill_days': def(z.number().int().min(0).max(60), 7),
  'habits.partial_keeps_streak': def(z.boolean(), false),

  // Calendar (docs/features/calendar.md "Settings")
  'calendar.view': def(z.enum(CALENDAR_VIEWS), 'week'),
  'calendar.visible_start_hour': def(z.number().int().min(0).max(23), 7),
  'calendar.visible_end_hour': def(z.number().int().min(1).max(24), 24),
  'calendar.slot_minutes': def(z.union([z.literal(15), z.literal(30), z.literal(60)]), 30),
  'calendar.show_weekends': def(z.boolean(), true),
  'calendar.show_completed': def(z.boolean(), true),
  'calendar.default_duration_minutes': def(z.number().int().min(5).max(480), 60),
  'calendar.show_habits': def(z.boolean(), false),
  // Minimum width of one day column in px; 0 = fit the window (wider columns scroll sideways).
  'calendar.column_width': def(z.union([z.literal(0), z.number().int().min(90).max(800)]), 0),
  'calendar.show_unscheduled': def(z.boolean(), true),

  // Gamification
  'gamification.penalty_mode': def(z.enum(['soft', 'hard', 'custom']), 'soft'),
  'penalty.overdue_enabled': def(z.boolean(), false),
  'penalty.overdue_first_pct': def(z.number().min(0).max(100), 50),
  'penalty.overdue_daily_pct': def(z.number().min(0).max(100), 10),
  'penalty.habit_miss_enabled': def(z.boolean(), false),
  'penalty.habit_miss_pct': def(z.number().min(0).max(100), 50),
  'skills.decay_enabled': def(z.boolean(), false),
  'skills.decay_after_days': def(z.number().int().min(1).max(365), 14),
  'skills.decay_daily_pct': def(z.number().min(0).max(100), 2),
  'gamification.allow_delevel': def(z.boolean(), false),
  'gamification.unlock_all_cosmetics': def(z.boolean(), false),
  'profile.animated_avatar': def(z.boolean(), false),
  'xp.difficulty_base': def(
    z.object({
      trivial: nonNegativeInt,
      easy: nonNegativeInt,
      medium: nonNegativeInt,
      hard: nonNegativeInt,
      epic: nonNegativeInt,
    }),
    { trivial: 5, easy: 10, medium: 20, hard: 40, epic: 80 },
  ),
  'xp.on_time_bonus': def(z.number().min(0).max(1), 0.1),
  'xp.streak_bonus_per_day': def(z.number().min(0).max(0.1), 0.005),
  'xp.streak_bonus_cap_days': def(z.number().int().min(0).max(365), 30),
  'xp.anti_farm_enabled': def(z.boolean(), true),
  'xp.level_curve': def(
    z.object({ base: z.number().positive(), exponent: z.number().min(1).max(3) }),
    { base: 100, exponent: 1.35 },
  ),
  'xp.skill_curve': def(
    z.object({ base: z.number().positive(), growth: z.number().min(1).max(3) }),
    {
      base: 50,
      growth: 1.3,
    },
  ),
  'xp.goal_completion': def(
    z.object({
      small: nonNegativeInt,
      medium: nonNegativeInt,
      large: nonNegativeInt,
      epic: nonNegativeInt,
    }),
    { small: 100, medium: 250, large: 500, epic: 1000 },
  ),
  'xp.milestone_base': def(nonNegativeInt, 50),
  'xp.review': def(
    z.object({ daily: nonNegativeInt, weekly: nonNegativeInt, monthly: nonNegativeInt }),
    { daily: 10, weekly: 40, monthly: 100 },
  ),
  'xp.focus_per_5min': def(nonNegativeInt, 1),
  'xp.achievement_by_rarity': def(
    z.object({
      common: nonNegativeInt,
      uncommon: nonNegativeInt,
      rare: nonNegativeInt,
      epic: nonNegativeInt,
      legendary: nonNegativeInt,
    }),
    { common: 10, uncommon: 25, rare: 50, epic: 100, legendary: 250 },
  ),
  'streak.min_actions': def(z.number().int().min(1).max(20), 1),
  'streak.auto_freeze': def(z.boolean(), true),
  'skills.strict_locks': def(z.boolean(), false),
  'skills.resource_xp': def(nonNegativeInt, 10),
  // Skills page (docs/features/skill-tree.md)
  'skills.view': def(z.enum(['canvas', 'list']), 'canvas'),
  'skills.direction': def(z.enum(['TB', 'LR']), 'TB'),
  'skills.show_minimap': def(z.boolean(), true),
  'skills.selected_tree': def(z.string().min(1).nullable(), null),

  // Notes & Obsidian
  'vault.mode': def(z.enum(['builtin', 'obsidian']), 'builtin'),
  'vault.path': def(z.string().min(1).nullable(), null),
  'vault.app_folder': def(z.string().min(1), 'LifeLikeGame'),
  'vault.mirror_goals': def(z.boolean(), true),
  'vault.mirror_skills': def(z.boolean(), true),
  'vault.mirror_tasks': def(z.boolean(), false),
  'vault.mirror_achievements': def(z.boolean(), false),
  'vault.daily_folder': def(z.string().min(1), 'Journal'),
  'vault.daily_format': def(z.string().min(1), 'YYYY-MM-DD'),
  'vault.daily_template': def(z.string().min(1).nullable(), null),
  'vault.graph_scope': def(z.enum(['app_folder', 'entire_vault']), 'app_folder'),
  'vault.attachments_folder': def(z.string().min(1), 'Attachments'),
  'vault.ignore': def(z.array(z.string()), []),
  // Folder names inside the app folder (docs/obsidian.md): never renamed silently.
  'vault.goals_folder': def(z.string().min(1), 'Goals'),
  'vault.skills_folder': def(z.string().min(1), 'Skills'),
  'vault.notes_folder': def(z.string().min(1), 'Notes'),
  'vault.templates_folder': def(z.string().min(1), 'Templates'),
  'editor.vim_mode': def(z.boolean(), false),
  'editor.live_preview': def(z.boolean(), true),
  'editor.spellcheck': def(z.boolean(), true),
  'editor.font_family': def(z.enum(['sans', 'mono']), 'sans'),

  // Notes page (docs/features/notes-and-graph.md)
  'notes.mode': def(z.enum(['live', 'source', 'reading']), 'live'),
  'notes.sort': def(z.enum(['name', 'modified', 'created']), 'name'),
  'notes.tree_scope': def(z.enum(['app', 'vault']), 'app'),
  'notes.open_tabs': def(z.array(z.string().min(1)).max(30), []),
  'notes.active_tab': def(z.string().min(1).nullable(), null),
  'notes.mirror_notice_shown': def(z.boolean(), false),

  // Graph page
  'graph.color_by': def(z.enum(['type', 'groups']), 'type'),
  'graph.groups': def(
    z.array(z.object({ query: z.string().min(1).max(200), color: hexColor })).max(20),
    [],
  ),
  'graph.show_orphans': def(z.boolean(), true),
  'graph.show_tasks': def(z.boolean(), false),
  'graph.show_tags': def(z.boolean(), false),
  'graph.show_attachments': def(z.boolean(), false),
  'graph.show_entities': def(z.boolean(), true),
  'graph.repulsion': def(z.number().min(1).max(100), 10),
  'graph.gravity': def(z.number().min(0).max(10), 1),
  'graph.link_distance': def(z.number().min(1).max(50), 10),
  'graph.node_size': def(z.number().min(0.5).max(3), 1),
  'graph.label_threshold': def(z.number().min(0).max(40), 8),
  'graph.animate': def(z.boolean(), true),
  'graph.local_depth': def(z.number().int().min(1).max(3), 1),

  // Notifications
  'notifications.task_reminder': def(z.boolean(), true),
  'notifications.task_lead_minutes': def(z.number().int().min(0).max(240), 10),
  'notifications.deadline_reminder': def(z.boolean(), true),
  'notifications.habit_reminder': def(z.boolean(), true),
  'notifications.morning_plan': def(z.boolean(), true),
  'notifications.morning_time': def(timeOfDay, '09:00'),
  'notifications.evening_review': def(z.boolean(), true),
  'notifications.weekly_review': def(z.boolean(), true),
  'notifications.streak_at_risk': def(z.boolean(), true),
  'notifications.celebrate_when_hidden': def(z.boolean(), false),
  'notifications.quiet_hours_enabled': def(z.boolean(), true),
  'notifications.quiet_start': def(timeOfDay, '23:00'),
  'notifications.quiet_end': def(timeOfDay, '08:00'),
  /** Internal: notifications paused from the tray until this ISO instant. */
  'notifications.paused_until': def(z.string().nullable(), null),
  /** Internal: the one-time "still running in the tray" hint was shown. */
  'notifications.tray_hint_shown': def(z.boolean(), false),

  // Focus
  'focus.length_minutes': def(z.number().int().min(1).max(180), 25),
  'focus.short_break_minutes': def(z.number().int().min(1).max(60), 5),
  'focus.long_break_minutes': def(z.number().int().min(1).max(120), 15),
  'focus.long_break_every': def(z.number().int().min(2).max(12), 4),
  'focus.auto_start_breaks': def(z.boolean(), false),
  'focus.sound_at_end': def(z.boolean(), true),
  'focus.strict': def(z.boolean(), false),
  'focus.ambient_sound': def(z.string(), 'off'),
  'focus.ambient_volume': def(unit, 0.5),
  /** User-added ambient sounds (files copied into the app data folder). */
  'focus.custom_sounds': def(
    z
      .array(
        z.object({
          id: z.string().min(1),
          name: z.string().min(1).max(80),
          file: z.string().min(1),
        }),
      )
      .max(20),
    [],
  ),
  /** Show the dimming focus overlay when a session starts. */
  'focus.overlay_on_start': def(z.boolean(), false),
  /** Internal: the running break (timestamps, so it survives a hidden window or a restart). */
  'focus.break': def(
    z
      .object({
        kind: z.enum(['short', 'long']),
        startedAt: z.string(),
        minutes: z.number().int().min(1).max(120),
      })
      .nullable(),
    null,
  ),
  /** Internal: focus sessions completed since the last long break (the long-break cycle). */
  'focus.cycle_count': def(z.number().int().min(0).max(100), 0),

  // Reviews (empty question lists mean "use the localized built-in questions")
  'reviews.daily_time': def(timeOfDay, '21:30'),
  'reviews.weekly_day': def(
    z.enum(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']),
    'sunday',
  ),
  'reviews.daily_questions': def(z.array(z.string()), []),
  'reviews.weekly_questions': def(z.array(z.string()), []),
  'reviews.ai_summary': def(z.boolean(), true),
  // The heading of the daily review section in the day's note; empty = the localized default.
  'reviews.daily_heading': def(z.string().max(80), ''),

  // AI
  'ai.fallback_enabled': def(z.boolean(), true),
  'ai.temperature': def(z.number().min(0).max(2), 0.4),
  'ai.max_output_tokens': def(z.number().int().min(128).max(32768), 4096),
  'ai.stream': def(z.boolean(), true),
  'ai.response_language': def(z.string().min(2), 'ru'),
  'ai.share_notes_content': def(z.boolean(), false),
  'ai.share_reviews': def(z.boolean(), true),
  'ai.share_bio': def(z.boolean(), true),
  'ai.show_context_preview': def(z.boolean(), true),
  /** Internal: the tip of the day for one date, so it is asked for at most once a day. */
  'ai.tip_cache': def(z.object({ date: z.string(), text: z.string() }).nullable(), null),
  /** Internal: the last conversation shown in the panel and on the AI page. */
  'ai.active_conversation': def(z.string().nullable(), null),

  // Hotkeys: action id -> accelerator. Empty = use the built-in defaults.
  'hotkeys.bindings': def(z.record(z.string(), z.string()), {}),

  // Privacy & security (the PIN hash itself never lives in this table)
  'privacy.app_lock': def(z.boolean(), false),
  'privacy.lock_after_minutes': def(z.number().int().min(1).max(240), 15),

  // Data
  'backup.enabled': def(z.boolean(), true),
  'backup.interval_hours': def(z.number().int().min(1).max(720), 24),
  'backup.keep': def(z.number().int().min(1).max(365), 14),
  'backup.folder': def(z.string().min(1).nullable(), null),
  'trash.auto_purge_days': def(z.number().int().min(1).max(3650), 30),
} as const;

// ---- Derived types and helpers ----------------------------------------------

type Defs = typeof defs;

export type SettingKey = keyof Defs;
export type SettingValue<K extends SettingKey> = z.output<Defs[K]['schema']>;
export type Settings = { [K in SettingKey]: SettingValue<K> };

export const SETTING_KEYS = Object.keys(defs) as SettingKey[];

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(defs, key);
}

/** The zod schema for one key (used to validate before writing). */
export function settingSchema<K extends SettingKey>(key: K): Defs[K]['schema'] {
  return defs[key].schema;
}

/** A fresh copy of the default for one key (safe to mutate). */
export function defaultSetting<K extends SettingKey>(key: K): SettingValue<K> {
  return structuredClone(defs[key].default) as SettingValue<K>;
}

/** A fresh object with every default. */
export function defaultSettings(): Settings {
  const result: Record<string, unknown> = {};
  for (const key of SETTING_KEYS) result[key] = defaultSetting(key);
  return result as Settings;
}

export interface ParsedSettings {
  settings: Settings;
  /** Keys whose stored value failed validation (their default was used instead). */
  invalidKeys: SettingKey[];
}

/**
 * Builds a full `Settings` object from raw stored values.
 * Unknown keys are ignored, missing keys use defaults, invalid values use defaults.
 */
export function parseSettings(raw: Readonly<Record<string, unknown>>): ParsedSettings {
  const settings = defaultSettings() as Record<string, unknown>;
  const invalidKeys: SettingKey[] = [];
  for (const key of SETTING_KEYS) {
    if (!Object.hasOwn(raw, key)) continue;
    const result = defs[key].schema.safeParse(raw[key]);
    if (result.success) settings[key] = result.data;
    else invalidKeys.push(key);
  }
  return { settings: settings as Settings, invalidKeys };
}

/**
 * Whole-object schema (every key tolerant: missing or invalid → default).
 * Handy for export/import validation.
 */
export const settingsSchema = z.object(
  Object.fromEntries(
    SETTING_KEYS.map((key) => {
      const schema: z.ZodType = defs[key].schema;
      return [key, schema.catch(defaultSetting(key))];
    }),
  ) as { [K in SettingKey]: z.ZodCatch<Defs[K]['schema']> },
);

/** Validates a value for a key, throwing a readable error when it is invalid. */
export function assertSettingValue<K extends SettingKey>(key: K, value: unknown): SettingValue<K> {
  const result = defs[key].schema.safeParse(value);
  if (!result.success) {
    throw new TypeError(`Invalid value for setting "${key}": ${z.prettifyError(result.error)}`);
  }
  return result.data as SettingValue<K>;
}
