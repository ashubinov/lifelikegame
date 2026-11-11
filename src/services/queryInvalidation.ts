/**
 * Keeps TanStack Query caches fresh: domain events on the bus map to query-key roots that are
 * invalidated (docs/01-architecture.md §2, step 5). Actions never touch the query client.
 *
 * Roots: `['tasks', …]` for task lists/details (and the calendar), `['goals', …]` for goals,
 * milestones and areas, `['habits', …]` for habits and their logs, `['skills', …]` for skill trees
 * and their XP, `['progress', …]` for XP, level and streak, `['achievements', …]` for achievements and cosmetics,
 * `['profile']` for the profile row, `['journal', …]` for reviews and the journal, `['notes', …]` for the notes index (tree, backlinks, search, graph). A goal's progress is derived from its
 * tasks, so every task event makes the goal queries stale too (and a skill lists its tasks).
 */
import type { QueryClient } from '@tanstack/react-query';
import type { DomainEvent, DomainEventMap, EventBus } from './bus';

export const TASKS_ROOT = 'tasks';
export const GOALS_ROOT = 'goals';
export const PROGRESS_ROOT = 'progress';
export const HABITS_ROOT = 'habits';
export const SKILLS_ROOT = 'skills';
export const ACHIEVEMENTS_ROOT = 'achievements';
export const PROFILE_ROOT = 'profile';
export const NOTES_ROOT = 'notes';
export const AI_ROOT = 'ai';
export const JOURNAL_ROOT = 'journal';
export const THEMES_ROOT = 'themes';
export const TRASH_ROOT = 'trash';
export const BACKUPS_ROOT = 'backups';

/** Which query roots an event makes stale. */
export function rootsFor(type: DomainEvent['type']): readonly string[] {
  switch (type) {
    case 'task.created':
    case 'task.updated':
    case 'task.deleted':
    case 'task.restored':
    case 'tasks.reordered':
      return [TASKS_ROOT, GOALS_ROOT, SKILLS_ROOT];
    case 'task.completed':
    case 'task.uncompleted':
      // Skill XP follows the task's completion.
      return [TASKS_ROOT, GOALS_ROOT, PROGRESS_ROOT, SKILLS_ROOT];
    case 'recurrence.materialized':
      return [TASKS_ROOT];
    case 'day.closed':
      return [TASKS_ROOT, HABITS_ROOT, PROGRESS_ROOT, SKILLS_ROOT, JOURNAL_ROOT];
    case 'focus.session_started':
    case 'focus.session_ended':
      // The running session and the totals the stats read live under the progress root.
      return [PROGRESS_ROOT];
    case 'habit.created':
    case 'habit.updated':
    case 'habit.deleted':
    case 'habit.restored':
    case 'habits.reordered':
      // A goal's page lists its habits.
      return [HABITS_ROOT, GOALS_ROOT];
    case 'habit.logged':
    case 'habit.log_cleared':
      return [HABITS_ROOT, PROGRESS_ROOT, SKILLS_ROOT];
    case 'skills.changed':
    case 'skill.xp_gained':
    case 'skill.level_up':
    case 'skill.mastered':
    case 'skill.unlocked':
      return [SKILLS_ROOT];
    case 'skill.links_changed':
      // Task sheets and habit forms show their skills, goal pages theirs.
      return [SKILLS_ROOT, TASKS_ROOT, HABITS_ROOT, GOALS_ROOT];
    case 'goal.created':
    case 'goal.updated':
    case 'goals.reordered':
    case 'goal.metric_logged':
    case 'milestone.created':
    case 'milestone.updated':
    case 'milestones.reordered':
    case 'areas.changed':
      return [GOALS_ROOT];
    case 'goal.deleted':
    case 'goal.restored':
    case 'milestone.deleted':
    case 'milestone.restored':
      // Deleting or restoring unlinks / re-links tasks.
      return [GOALS_ROOT, TASKS_ROOT, SKILLS_ROOT];
    case 'goal.completed':
    case 'goal.reopened':
    case 'milestone.completed':
    case 'milestone.reopened':
      return [GOALS_ROOT, PROGRESS_ROOT];
    case 'xp.gained':
    case 'xp.reverted':
    case 'level.up':
      return [PROGRESS_ROOT, SKILLS_ROOT];
    case 'achievement.unlocked':
    case 'achievements.changed':
    case 'cosmetics.unlocked':
    case 'cosmetics.changed':
      // The profile shows the showcase, the equipped frame and the lifetime stats.
      return [ACHIEVEMENTS_ROOT, PROFILE_ROOT, PROGRESS_ROOT];
    case 'profile.changed':
      return [PROFILE_ROOT, ACHIEVEMENTS_ROOT];
    case 'vault.opened':
    case 'notes.changed':
    case 'note.created':
    case 'note.saved':
    case 'note.deleted':
      // Backlinks, search, the graph and an entity's mentions all come from the index.
      return [NOTES_ROOT];
    case 'ai.changed':
      return [AI_ROOT];
    case 'review.saved':
      // The journal, the stats' mood chart and the XP of the first save.
      return [JOURNAL_ROOT, PROGRESS_ROOT, TASKS_ROOT];
    case 'review.summary_saved':
      return [JOURNAL_ROOT];
    case 'ai.proposal_applied':
    case 'ai.proposal_reverted':
      // A proposal can touch almost everything the app shows.
      return [
        AI_ROOT,
        TASKS_ROOT,
        GOALS_ROOT,
        HABITS_ROOT,
        SKILLS_ROOT,
        ACHIEVEMENTS_ROOT,
        PROGRESS_ROOT,
        NOTES_ROOT,
      ];
    case 'themes.changed':
      return [THEMES_ROOT];
    case 'data.backup_created':
      return [BACKUPS_ROOT];
    case 'data.changed':
      return [
        TASKS_ROOT,
        GOALS_ROOT,
        HABITS_ROOT,
        SKILLS_ROOT,
        ACHIEVEMENTS_ROOT,
        PROGRESS_ROOT,
        PROFILE_ROOT,
        JOURNAL_ROOT,
        TRASH_ROOT,
      ];
    default:
      return [];
  }
}

/**
 * Subscribes to the bus. Several events from one action (completed + xp.gained + level.up) are
 * coalesced into a single invalidation per root. Returns the unsubscribe function.
 */
export function installQueryInvalidation(
  client: Pick<QueryClient, 'invalidateQueries'>,
  bus: EventBus<DomainEventMap>,
): () => void {
  const pending = new Set<string>();
  let scheduled = false;

  const flush = (): void => {
    scheduled = false;
    const roots = [...pending];
    pending.clear();
    for (const root of roots) {
      void client.invalidateQueries({ queryKey: [root] });
    }
  };

  return bus.onAny((event) => {
    const roots = rootsFor(event.type);
    if (roots.length === 0) return;
    for (const root of roots) pending.add(root);
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(flush);
    }
  });
}
