/**
 * The metrics registry of the achievement DSL (docs/features/achievements.md).
 *
 * Only metadata lives here: which filters and windows a metric understands, which domain events
 * can change it (so the engine re-evaluates just the affected achievements) and which slice of the
 * activity snapshot it reads. The calculators themselves are in `calculate.ts`.
 */

export const METRIC_NAMES = [
  'tasks_completed',
  'tasks_completed_on_time',
  'tasks_completed_hard_plus',
  'habit_logs_done',
  'focus_minutes',
  'focus_sessions_completed',
  'notes_created',
  'note_words_written',
  'reviews_done',
  'goals_completed',
  'milestones_completed',
  'xp_total',
  'xp_in_window',
  'active_days',
  'perfect_days',
  'early_tasks',
  'late_tasks',
  'skills_leveled',
  'ai_proposals_applied',
  // Added in M5 so that "any skill / any tree" built-ins can be written in the DSL:
  'skills_mastered',
  'trees_completed',
  'comebacks',
] as const;
export type MetricName = (typeof METRIC_NAMES)[number];

export const FILTER_KEYS = [
  'goalId',
  'skillId',
  'treeId',
  'areaId',
  'tag',
  'difficulty',
  'habitId',
  'type',
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];

/** The part of the activity snapshot a metric reads. The engine only loads what it needs. */
export type SnapshotSection =
  | 'tasks'
  | 'plannedDays'
  | 'habitLogs'
  | 'goals'
  | 'milestones'
  | 'xp'
  | 'activeDays'
  | 'skills'
  | 'focus'
  | 'notes'
  | 'reviews'
  | 'ai';

export interface MetricDef {
  /** Filter keys this metric accepts. */
  filters: readonly FilterKey[];
  /** `false`: a window makes no sense (a lifetime total, or a derived count). */
  windowable: boolean;
  /** `true`: the metric is meaningless without a window (`xp_in_window`). */
  windowRequired?: boolean;
  section: SnapshotSection;
  /**
   * Event types that can change the value. Events of milestones that do not exist yet (notes,
   * reviews, focus, AI) are reserved names: those milestones must emit them. `day.closed` and the
   * start-up pass are the safety net in the meantime.
   */
  triggers: readonly string[];
}

const TASK_FILTERS = ['goalId', 'skillId', 'treeId', 'areaId', 'tag', 'difficulty'] as const;
const TASK_EVENTS = ['task.completed', 'task.uncompleted'] as const;

export const METRICS: Readonly<Record<MetricName, MetricDef>> = {
  tasks_completed: {
    filters: TASK_FILTERS,
    windowable: true,
    section: 'tasks',
    triggers: TASK_EVENTS,
  },
  tasks_completed_on_time: {
    filters: TASK_FILTERS,
    windowable: true,
    section: 'tasks',
    triggers: TASK_EVENTS,
  },
  tasks_completed_hard_plus: {
    filters: ['goalId', 'skillId', 'treeId', 'areaId', 'tag'],
    windowable: true,
    section: 'tasks',
    triggers: TASK_EVENTS,
  },
  early_tasks: {
    filters: TASK_FILTERS,
    windowable: true,
    section: 'tasks',
    triggers: TASK_EVENTS,
  },
  late_tasks: {
    filters: TASK_FILTERS,
    windowable: true,
    section: 'tasks',
    triggers: TASK_EVENTS,
  },
  habit_logs_done: {
    filters: ['habitId'],
    windowable: true,
    section: 'habitLogs',
    triggers: ['habit.logged', 'habit.log_cleared'],
  },
  focus_minutes: {
    filters: [],
    windowable: true,
    section: 'focus',
    triggers: ['focus.session_ended', 'day.closed'],
  },
  focus_sessions_completed: {
    filters: [],
    windowable: true,
    section: 'focus',
    triggers: ['focus.session_ended', 'day.closed'],
  },
  notes_created: {
    filters: [],
    windowable: true,
    section: 'notes',
    triggers: ['note.created', 'day.closed'],
  },
  note_words_written: {
    filters: [],
    windowable: true,
    section: 'notes',
    triggers: ['note.saved', 'day.closed'],
  },
  reviews_done: {
    filters: ['type'],
    windowable: true,
    section: 'reviews',
    triggers: ['review.saved', 'day.closed'],
  },
  goals_completed: {
    filters: ['areaId'],
    windowable: true,
    section: 'goals',
    triggers: ['goal.completed', 'goal.reopened'],
  },
  milestones_completed: {
    filters: ['goalId'],
    windowable: true,
    section: 'milestones',
    triggers: ['milestone.completed', 'milestone.reopened'],
  },
  xp_total: {
    filters: [],
    windowable: false,
    section: 'xp',
    triggers: ['xp.gained', 'xp.reverted'],
  },
  xp_in_window: {
    filters: [],
    windowable: true,
    windowRequired: true,
    section: 'xp',
    triggers: ['xp.gained', 'xp.reverted'],
  },
  active_days: {
    filters: [],
    windowable: true,
    section: 'activeDays',
    triggers: [
      'task.completed',
      'task.uncompleted',
      'habit.logged',
      'habit.log_cleared',
      'day.closed',
    ],
  },
  perfect_days: {
    filters: [],
    windowable: true,
    section: 'plannedDays',
    triggers: ['task.completed', 'task.uncompleted', 'day.closed'],
  },
  skills_leveled: {
    filters: ['skillId', 'treeId'],
    windowable: false,
    section: 'skills',
    triggers: ['skill.level_up', 'skill.unlocked'],
  },
  skills_mastered: {
    filters: ['treeId'],
    windowable: false,
    section: 'skills',
    triggers: ['skill.mastered', 'skills.changed'],
  },
  trees_completed: {
    filters: [],
    windowable: false,
    section: 'skills',
    triggers: ['skill.mastered', 'skills.changed'],
  },
  ai_proposals_applied: {
    filters: [],
    windowable: true,
    section: 'ai',
    triggers: ['ai.proposal_applied', 'day.closed'],
  },
  comebacks: {
    filters: [],
    windowable: false,
    section: 'activeDays',
    triggers: ['task.completed', 'habit.logged', 'day.closed'],
  },
};

export function isMetricName(value: string): value is MetricName {
  return (METRIC_NAMES as readonly string[]).includes(value);
}
