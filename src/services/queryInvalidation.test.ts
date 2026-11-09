import { describe, expect, it, vi } from 'vitest';
import { createEventBus, type DomainEventMap } from './bus';
import {
  GOALS_ROOT,
  installQueryInvalidation,
  PROGRESS_ROOT,
  rootsFor,
  SKILLS_ROOT,
  TASKS_ROOT,
  ACHIEVEMENTS_ROOT,
  PROFILE_ROOT,
} from './queryInvalidation';

describe('rootsFor', () => {
  it('achievements, cosmetics and profile changes refresh the achievement and profile queries', () => {
    for (const type of [
      'achievement.unlocked',
      'achievements.changed',
      'cosmetics.unlocked',
      'cosmetics.changed',
    ] as const) {
      expect(rootsFor(type)).toEqual([ACHIEVEMENTS_ROOT, PROFILE_ROOT, PROGRESS_ROOT]);
    }
    expect(rootsFor('profile.changed')).toEqual([PROFILE_ROOT, ACHIEVEMENTS_ROOT]);
  });

  it('a task change makes goal progress stale too (it is derived from tasks)', () => {
    expect(rootsFor('task.created')).toEqual([TASKS_ROOT, GOALS_ROOT, SKILLS_ROOT]);
    expect(rootsFor('task.completed')).toEqual([
      TASKS_ROOT,
      GOALS_ROOT,
      PROGRESS_ROOT,
      SKILLS_ROOT,
    ]);
    expect(rootsFor('task.uncompleted')).toContain(GOALS_ROOT);
  });

  it('goal and milestone events refresh goals; completion also refreshes XP', () => {
    expect(rootsFor('goal.updated')).toEqual([GOALS_ROOT]);
    expect(rootsFor('areas.changed')).toEqual([GOALS_ROOT]);
    expect(rootsFor('goal.completed')).toEqual([GOALS_ROOT, PROGRESS_ROOT]);
    expect(rootsFor('milestone.reopened')).toEqual([GOALS_ROOT, PROGRESS_ROOT]);
  });

  it('deleting or restoring a goal or milestone re-links tasks, so tasks refresh as well', () => {
    for (const type of [
      'goal.deleted',
      'goal.restored',
      'milestone.deleted',
      'milestone.restored',
    ] as const) {
      expect(rootsFor(type)).toEqual([GOALS_ROOT, TASKS_ROOT, SKILLS_ROOT]);
    }
  });

  it('skill XP follows the ledger: completing, logging and XP events refresh the skills', () => {
    for (const type of ['task.completed', 'habit.logged', 'xp.gained', 'xp.reverted'] as const) {
      expect(rootsFor(type)).toContain(SKILLS_ROOT);
    }
    expect(rootsFor('skills.changed')).toEqual([SKILLS_ROOT]);
    expect(rootsFor('skill.level_up')).toEqual([SKILLS_ROOT]);
    // Links show up on task sheets, habit forms and goal pages as well.
    expect(rootsFor('skill.links_changed')).toEqual(
      expect.arrayContaining([SKILLS_ROOT, TASKS_ROOT, 'habits', GOALS_ROOT]),
    );
  });

  it('ignores events that change no query data', () => {
    expect(rootsFor('settings.changed')).toEqual([]);
    expect(rootsFor('undo.pushed')).toEqual([]);
  });
});

describe('installQueryInvalidation', () => {
  it('coalesces the events of one action into a single invalidation per root', async () => {
    const bus = createEventBus<DomainEventMap>();
    const invalidateQueries = vi.fn();
    installQueryInvalidation({ invalidateQueries }, bus);

    bus.emit({
      type: 'goal.completed',
      goalId: 'g',
      xp: 250,
      tasksDone: 1,
      daysTaken: 1,
      logicalDate: '2026-11-07',
    });
    bus.emit({
      type: 'xp.gained',
      amount: 250,
      reason: 'goal',
      sourceId: 'g',
      taskId: null,
      totalXp: 250,
      logicalDate: '2026-11-07',
    });
    await Promise.resolve();

    const roots = invalidateQueries.mock.calls.map(
      ([filter]) => (filter as { queryKey: string[] }).queryKey[0],
    );
    expect(roots.sort()).toEqual([GOALS_ROOT, PROGRESS_ROOT, SKILLS_ROOT].sort());
  });
});
