import type { Task, TaskNode } from '@/domain/tasks/types';

let counter = 0;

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
