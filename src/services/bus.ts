/**
 * Typed domain event bus (docs/01-architecture.md §3).
 *
 * Actions emit events *after* their transaction commits. UI effects (toasts, overlays,
 * sounds) and services (activity log, query invalidation, achievements later) subscribe here
 * instead of being called from inside actions.
 */
import type { Rarity } from '@/domain/achievements/types';
import type { DaySummary, XpReason } from '@/domain/gamification/events';
import type { LogicalDate } from '@/domain/time';

/** Describes an undoable action; the UI translates `kind` (namespace `tasks`, key `undo.<kind>`). */
export type UndoKind =
  | 'task_created'
  | 'task_edited'
  | 'task_completed'
  | 'task_uncompleted'
  | 'task_deleted'
  | 'task_restored'
  | 'task_moved'
  | 'task_status'
  | 'goal_created'
  | 'goal_edited'
  | 'goal_status'
  | 'goal_completed'
  | 'goal_reopened'
  | 'goal_deleted'
  | 'goal_restored'
  | 'goal_moved'
  | 'milestone_created'
  | 'milestone_edited'
  | 'milestone_completed'
  | 'milestone_reopened'
  | 'milestone_deleted'
  | 'milestone_moved'
  | 'area_changed'
  | 'metric_logged'
  | 'habit_created'
  | 'habit_edited'
  | 'habit_logged'
  | 'habit_unlogged'
  | 'habit_archived'
  | 'habit_unarchived'
  | 'habit_deleted'
  | 'habit_restored'
  | 'habit_moved'
  | 'habit_note'
  | 'task_recurrence'
  | 'task_series'
  | 'skill_tree_created'
  | 'skill_tree_edited'
  | 'skill_tree_deleted'
  | 'skill_tree_restored'
  | 'skill_tree_moved'
  | 'skill_created'
  | 'skill_edited'
  | 'skill_deleted'
  | 'skill_restored'
  | 'skill_moved'
  | 'skill_layout_reset'
  | 'skill_edge_added'
  | 'skill_edge_edited'
  | 'skill_edge_removed'
  | 'skill_resource'
  | 'skill_links'
  | 'achievement_created'
  | 'achievement_edited'
  | 'achievement_deleted'
  | 'achievement_restored';

/** Event name → payload. Add new events here; the union below is derived from it. */
export interface DomainEventMap {
  'settings.changed': { key: string };
  'theme.changed': { themeId: string };
  /** The user's own themes were created, edited, imported or deleted (theme editor, M10). */
  'themes.changed': object;
  /** Rows changed outside the usual actions (trash restore/purge, import): refresh everything. */
  'data.changed': object;
  'data.backup_created': { name: string };

  // Tasks
  'task.created': { taskId: string; parentTaskId: string | null };
  'task.updated': { taskId: string };
  'task.completed': {
    taskId: string;
    parentTaskId: string | null;
    xp: number;
    logicalDate: LogicalDate;
    /** The last open subtask of an open parent was just finished: suggest finishing the parent. */
    allSubtasksDone: boolean;
  };
  'task.uncompleted': { taskId: string; xpReverted: number };
  'task.deleted': { taskId: string };
  'task.restored': { taskId: string };
  'tasks.reordered': { taskIds: string[] };
  /** Instances of recurring series were created (lazily, or when a task became a series). */
  'recurrence.materialized': { created: number };

  // Goals, milestones, areas
  'goal.created': { goalId: string };
  'goal.updated': { goalId: string };
  'goal.completed': {
    goalId: string;
    xp: number;
    /** Top-level tasks of the goal that are done. */
    tasksDone: number;
    /** Days from the start (or creation) to completion, counted inclusively; at least 1. */
    daysTaken: number;
    logicalDate: LogicalDate;
  };
  'goal.reopened': { goalId: string; xpReverted: number };
  'goal.deleted': { goalId: string };
  'goal.restored': { goalId: string };
  'goals.reordered': { goalIds: string[] };
  'goal.metric_logged': { goalId: string; value: number };
  'milestone.created': { goalId: string; milestoneId: string };
  'milestone.updated': { goalId: string; milestoneId: string };
  'milestone.completed': {
    goalId: string;
    milestoneId: string;
    xp: number;
    logicalDate: LogicalDate;
  };
  'milestone.reopened': { goalId: string; milestoneId: string; xpReverted: number };
  'milestone.deleted': { goalId: string; milestoneId: string };
  'milestone.restored': { goalId: string; milestoneId: string };
  'milestones.reordered': { goalId: string };
  'areas.changed': object;

  // Habits
  'habit.created': { habitId: string };
  'habit.updated': { habitId: string };
  'habit.deleted': { habitId: string };
  'habit.restored': { habitId: string };
  'habits.reordered': { habitIds: string[] };
  'habit.logged': {
    habitId: string;
    date: LogicalDate;
    status: 'done' | 'partial' | 'skipped';
    value: number;
    /** Profile XP this log earned (streak bonus included). */
    xp: number;
    /** The streak-milestone bonus inside `xp` (0 when none). */
    bonusXp: number;
    /** The streak length that earned the bonus, if any. */
    milestone: number | null;
  };
  'habit.log_cleared': { habitId: string; date: LogicalDate; xpReverted: number };

  // Skills
  /** A tree, skill or prerequisite was created, edited, moved or removed. */
  'skills.changed': { treeId: string | null };
  /** Tasks, habits or goals were linked to / unlinked from skills. */
  'skill.links_changed': object;
  'skill.xp_gained': {
    skillId: string;
    /** The skill's share of the source's XP. */
    amount: number;
    reason: XpReason;
    sourceId: string;
  };
  'skill.level_up': { skillId: string; from: number; to: number };
  'skill.mastered': { skillId: string };
  /** A skill's prerequisites are all met now. */
  'skill.unlocked': { skillId: string };

  // Achievements, cosmetics, profile
  'achievement.unlocked': {
    achievementId: string;
    key: string | null;
    rarity: Rarity;
    /** Profile XP the unlock paid. */
    xp: number;
    /** Cosmetics the unlock opened (its reward, and any level-based ones its XP reached). */
    cosmeticIds: string[];
  };
  /** Definitions, progress or the showcase changed (create, edit, delete, manual unlock…). */
  'achievements.changed': object;
  'cosmetics.unlocked': { cosmeticIds: string[] };
  'cosmetics.changed': object;
  'profile.changed': object;

  // Notes & vault (M6)
  /** The vault was opened (or switched) and indexing started. */
  'vault.opened': { mode: 'builtin' | 'obsidian' };
  /** A scan or watcher batch finished; something in the index changed. */
  'notes.changed': { paths: string[] };
  'note.created': { noteId: string; path: string };
  /** A note was saved from the editor. `words` is its word count after the save. */
  'note.saved': { noteId: string; path: string; words: number };
  'note.deleted': { noteId: string; path: string };
  /** A note (or the notes of a renamed folder) got a new path; open editors follow it. */
  'note.renamed': { noteId: string; from: string; to: string };
  /** Another program changed a note that the app has indexed (the editor may need to reload). */
  'note.external_change': { path: string };
  /** A mirror note was deleted or damaged outside the app and has been recreated. */
  'mirror.recreated': { entityType: string; entityId: string };
  /** The first time the user edits app-owned frontmatter of a mirror note outside the app. */
  'mirror.notice': { path: string };

  // AI (M8)
  /** Providers, conversations, messages, proposals or the memory changed. */
  'ai.changed': object;
  /** A proposal was applied (all or part of it); `created` counts the things it made. */
  'ai.proposal_applied': { proposalId: string; created: number };
  'ai.proposal_reverted': { proposalId: string };

  // XP & progress
  'xp.gained': {
    amount: number;
    reason: XpReason;
    sourceId: string | null;
    taskId: string | null;
    totalXp: number;
    logicalDate: LogicalDate;
  };
  'xp.reverted': { amount: number; sourceId: string; totalXp: number };
  'level.up': { from: number; to: number; totalXp: number; cosmeticIds: string[] };

  // Time
  'day.closed': { date: LogicalDate; summary: DaySummary };

  // Focus
  'focus.session_started': { sessionId: string; taskId: string | null; plannedMinutes: number };
  'focus.session_ended': {
    sessionId: string;
    taskId: string | null;
    /** Whole minutes that counted. */
    minutes: number;
    /** The planned time ran out (as opposed to stopping early). */
    completed: boolean;
    /** Stopped early with `focus.strict` on (no XP). */
    abandoned: boolean;
    xp: number;
    logicalDate: LogicalDate;
  };

  // Reviews & journal (M9)
  'review.saved': {
    reviewId: string;
    reviewType: 'daily' | 'weekly' | 'monthly';
    periodStart: LogicalDate;
    /** XP paid by this save (only the first save of a period pays). */
    xp: number;
  };
  /** A review's AI summary was stored or cleared. */
  'review.summary_saved': { reviewId: string };

  // Undo
  'undo.pushed': { kind: UndoKind; params: Record<string, string | number> };
  'undo.performed': {
    direction: 'undo' | 'redo';
    kind: UndoKind;
    params: Record<string, string | number>;
  };
}

/** Any object type whose keys are event names and values are payload objects. */
type EventMap = object;

/** `{ type: 'settings.changed', key }` — a discriminated union over the event map. */
export type BusEvent<M extends EventMap> = {
  [K in keyof M & string]: { type: K } & M[K];
}[keyof M & string];

export type DomainEvent = BusEvent<DomainEventMap>;

export interface EventBus<M extends EventMap> {
  /** Subscribe to one event type. Returns an unsubscribe function. */
  on<K extends keyof M & string>(
    type: K,
    handler: (event: Extract<BusEvent<M>, { type: K }>) => void,
  ): () => void;
  /** Subscribe to every event (used by the activity log). */
  onAny(handler: (event: BusEvent<M>) => void): () => void;
  /** Deliver an event synchronously to all current subscribers, in subscription order. */
  emit(event: BusEvent<M>): void;
  /** Remove every subscriber (tests, hot reload). */
  clear(): void;
}

export interface EventBusOptions {
  /** Called when a subscriber throws. A failing subscriber never breaks the others. */
  onError?: (error: unknown, event: { type: string }) => void;
}

type AnyHandler = (event: never) => void;

export function createEventBus<M extends EventMap>(options: EventBusOptions = {}): EventBus<M> {
  const byType = new Map<string, Set<AnyHandler>>();
  const any = new Set<(event: BusEvent<M>) => void>();
  const onError =
    options.onError ??
    ((error: unknown, event: { type: string }) => {
      console.error(`[bus] subscriber for "${event.type}" failed`, error);
    });

  function safeCall(fn: () => void, event: { type: string }): void {
    try {
      fn();
    } catch (error) {
      onError(error, event);
    }
  }

  return {
    on(type, handler) {
      let set = byType.get(type);
      if (!set) {
        set = new Set();
        byType.set(type, set);
      }
      const stored = handler as AnyHandler;
      set.add(stored);
      return () => {
        byType.get(type)?.delete(stored);
      };
    },

    onAny(handler) {
      any.add(handler);
      return () => {
        any.delete(handler);
      };
    },

    emit(event) {
      // Copy so handlers may (un)subscribe while we iterate.
      const typed = [...(byType.get(event.type) ?? [])];
      for (const handler of typed) {
        safeCall(() => {
          (handler as (e: BusEvent<M>) => void)(event);
        }, event);
      }
      for (const handler of [...any]) {
        safeCall(() => {
          handler(event);
        }, event);
      }
    },

    clear() {
      byType.clear();
      any.clear();
    },
  };
}

/** The app-wide bus. */
export const bus: EventBus<DomainEventMap> = createEventBus<DomainEventMap>();
