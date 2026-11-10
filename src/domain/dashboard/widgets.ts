/**
 * The dashboard's widgets (docs/features/stats-and-dashboard.md "Dashboard"): which exist, how
 * big each one starts and the per-widget settings. `ai_tip` (M8) is hidden from the library until an AI provider exists.
 */
import { z } from 'zod';

export const WIDGET_IDS = [
  'level_card',
  'streak',
  'today_tasks',
  'habits_today',
  'active_goals',
  'upcoming',
  'xp_chart',
  'activity_heatmap',
  'skill_focus',
  'recent_achievements',
  'quick_note',
  'focus_timer',
  'quote',
  'ai_tip',
] as const;
export type WidgetId = (typeof WIDGET_IDS)[number];

export function isWidgetId(value: string): value is WidgetId {
  return (WIDGET_IDS as readonly string[]).includes(value);
}

/** The grid: 12 columns of 40 px rows on a wide window, one wide column on a narrow one. */
export const GRID_ROW_HEIGHT = 40;
export const DASHBOARD_BREAKPOINTS = { lg: 720, sm: 0 } as const;
export const DASHBOARD_COLS = { lg: 12, sm: 2 } as const;
export type DashboardBreakpoint = keyof typeof DASHBOARD_COLS;

export interface WidgetSize {
  w: number;
  h: number;
  minW: number;
  minH: number;
}

/** Size on the 12-column grid. The narrow layout always uses the full width. */
export const WIDGET_SIZES: Record<WidgetId, WidgetSize> = {
  level_card: { w: 6, h: 4, minW: 3, minH: 3 },
  streak: { w: 6, h: 4, minW: 3, minH: 3 },
  today_tasks: { w: 6, h: 8, minW: 4, minH: 4 },
  habits_today: { w: 6, h: 8, minW: 3, minH: 3 },
  active_goals: { w: 6, h: 7, minW: 4, minH: 4 },
  upcoming: { w: 6, h: 7, minW: 3, minH: 3 },
  xp_chart: { w: 12, h: 6, minW: 4, minH: 4 },
  activity_heatmap: { w: 12, h: 6, minW: 6, minH: 4 },
  skill_focus: { w: 6, h: 6, minW: 3, minH: 4 },
  recent_achievements: { w: 6, h: 6, minW: 3, minH: 4 },
  quick_note: { w: 6, h: 5, minW: 3, minH: 4 },
  focus_timer: { w: 4, h: 5, minW: 3, minH: 4 },
  quote: { w: 6, h: 3, minW: 3, minH: 2 },
  ai_tip: { w: 6, h: 3, minW: 3, minH: 2 },
};

/** Row-major order of the default layout (top row first). */
export const DEFAULT_WIDGETS: readonly WidgetId[] = [
  'level_card',
  'streak',
  'today_tasks',
  'habits_today',
  'active_goals',
  'upcoming',
  'xp_chart',
];

// ---- Per-widget settings --------------------------------------------------------------------------

export const QUOTE_ROTATIONS = ['daily', 'hourly', 'every_open'] as const;
export type QuoteRotation = (typeof QUOTE_ROTATIONS)[number];

export const widgetSettingsSchema = z.object({
  today_tasks: z.object({
    /** How many tasks are listed (5–10). */
    limit: z.number().int().min(5).max(10),
    include_overdue: z.boolean(),
  }),
  active_goals: z.object({ limit: z.number().int().min(1).max(5) }),
  upcoming: z.object({ days: z.union([z.literal(7), z.literal(14), z.literal(30)]) }),
  xp_chart: z.object({
    days: z.union([z.literal(14), z.literal(30), z.literal(60), z.literal(90)]),
  }),
  skill_focus: z.object({ limit: z.number().int().min(1).max(5) }),
  quote: z.object({ rotation: z.enum(QUOTE_ROTATIONS) }),
});
export type WidgetSettings = z.infer<typeof widgetSettingsSchema>;

export const DEFAULT_WIDGET_SETTINGS: WidgetSettings = {
  today_tasks: { limit: 7, include_overdue: true },
  active_goals: { limit: 5 },
  upcoming: { days: 14 },
  xp_chart: { days: 30 },
  skill_focus: { limit: 3 },
  quote: { rotation: 'daily' },
};

export const MAX_QUOTES = 100;
export const MAX_QUOTE_LENGTH = 300;
export const quotesSchema = z.array(z.string().min(1).max(MAX_QUOTE_LENGTH)).max(MAX_QUOTES);
