import type { Area, Goal, Milestone } from '@/domain/goals/types';
import type { Task, TaskNode } from '@/domain/tasks/types';

let counter = 0;

/** A goal with sensible defaults (docs/testing.md "Factories"). */
export function makeGoal(overrides: Partial<Goal> = {}): Goal {
  counter += 1;
  return {
    id: overrides.id ?? `goal-${String(counter).padStart(4, '0')}`,
    parentGoalId: null,
    areaId: null,
    title: `Goal ${counter}`,
    description: null,
    why: null,
    status: 'active',
    priority: 1,
    size: 'medium',
    progressMode: 'tasks',
    metricUnit: null,
    metricStart: null,
    metricTarget: null,
    metricCurrent: null,
    manualProgress: null,
    includeSubgoals: false,
    startDate: null,
    targetDate: null,
    completedAt: null,
    color: null,
    icon: null,
    notePath: null,
    source: 'user',
    proposalId: null,
    sortOrder: counter,
    createdAt: `2026-11-01T10:00:${String(counter % 60).padStart(2, '0')}.000Z`,
    updatedAt: '2026-11-01T10:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

export function makeMilestone(overrides: Partial<Milestone> = {}): Milestone {
  counter += 1;
  return {
    id: overrides.id ?? `milestone-${String(counter).padStart(4, '0')}`,
    goalId: 'goal-0001',
    title: `Milestone ${counter}`,
    description: null,
    sortOrder: counter,
    status: 'open',
    dueDate: null,
    completedAt: null,
    xpReward: null,
    createdAt: `2026-11-01T10:00:${String(counter % 60).padStart(2, '0')}.000Z`,
    updatedAt: '2026-11-01T10:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

export function makeArea(overrides: Partial<Area> = {}): Area {
  counter += 1;
  return {
    id: overrides.id ?? `area-${String(counter).padStart(4, '0')}`,
    name: `Area ${counter}`,
    color: null,
    icon: null,
    sortOrder: counter,
    archivedAt: null,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    ...overrides,
  };
}

/** A task with sensible defaults (docs/testing.md "Factories"). */
export function makeTask(overrides: Partial<Task> = {}): Task {
  counter += 1;
  const id = overrides.id ?? `task-${String(counter).padStart(4, '0')}`;
  return {
    id,
    parentTaskId: null,
    goalId: null,
    milestoneId: null,
    title: `Task ${counter}`,
    description: null,
    status: 'todo',
    priority: 1,
    difficulty: 'easy',
    xpOverride: null,
    estimateMinutes: null,
    scheduledDate: null,
    scheduledTime: null,
    durationMinutes: null,
    dueDate: null,
    recurrence: null,
    recurrenceParentId: null,
    completedAt: null,
    completedDate: null,
    rolloverCount: 0,
    source: 'user',
    proposalId: null,
    notePath: null,
    sortOrder: counter,
    createdAt: `2026-11-01T10:00:${String(counter % 60).padStart(2, '0')}.000Z`,
    updatedAt: '2026-11-01T10:00:00.000Z',
    deletedAt: null,
    tags: [],
    ...overrides,
  };
}

export function makeNode(overrides: Partial<TaskNode> = {}): TaskNode {
  const { children, ...task } = overrides;
  return { ...makeTask(task), children: children ?? [] };
}
