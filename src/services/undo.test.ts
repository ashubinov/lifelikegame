import { describe, expect, it, vi } from 'vitest';
import { createEventBus, type DomainEventMap } from './bus';
import { createUndoStack, UNDO_LIMIT, type UndoEntry } from './undo';

function entry(log: string[], name: string, overrides: Partial<UndoEntry> = {}): UndoEntry {
  return {
    kind: 'task_edited',
    undo: () => {
      log.push(`undo ${name}`);
      return Promise.resolve();
    },
    redo: () => {
      log.push(`redo ${name}`);
      return Promise.resolve();
    },
    ...overrides,
  };
}

describe('undo stack', () => {
  it('undoes in reverse order and redoes in forward order', async () => {
    const log: string[] = [];
    const stack = createUndoStack();
    stack.push(entry(log, 'a'));
    stack.push(entry(log, 'b'));

    await stack.undo();
    await stack.undo();
    expect(log).toEqual(['undo b', 'undo a']);
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(true);

    await stack.redo();
    expect(log).toEqual(['undo b', 'undo a', 'redo a']);
  });

  it('resolves null when there is nothing to undo or redo', async () => {
    const stack = createUndoStack();
    expect(await stack.undo()).toBeNull();
    expect(await stack.redo()).toBeNull();
  });

  it('a new action clears the redo history', async () => {
    const log: string[] = [];
    const stack = createUndoStack();
    stack.push(entry(log, 'a'));
    await stack.undo();
    expect(stack.canRedo).toBe(true);
    stack.push(entry(log, 'b'));
    expect(stack.canRedo).toBe(false);
  });

  it(`keeps only the last ${UNDO_LIMIT} actions`, async () => {
    const log: string[] = [];
    const stack = createUndoStack();
    for (let i = 0; i < UNDO_LIMIT + 10; i += 1) stack.push(entry(log, String(i)));
    let undone = 0;
    while (await stack.undo()) undone += 1;
    expect(undone).toBe(UNDO_LIMIT);
    expect(log[0]).toBe(`undo ${String(UNDO_LIMIT + 9)}`);
  });

  it('serialises concurrent undo calls so each entry is reversed once', async () => {
    const log: string[] = [];
    const slow = (name: string): UndoEntry =>
      entry(log, name, {
        undo: async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          log.push(`undo ${name}`);
        },
      });
    const stack = createUndoStack();
    stack.push(slow('a'));
    stack.push(slow('b'));
    await Promise.all([stack.undo(), stack.undo(), stack.undo()]);
    expect(log).toEqual(['undo b', 'undo a']);
  });

  it('drops an entry whose undo fails and keeps the stack usable', async () => {
    const log: string[] = [];
    const stack = createUndoStack();
    stack.push(entry(log, 'ok'));
    stack.push(entry(log, 'broken', { undo: () => Promise.reject(new Error('gone')) }));
    await expect(stack.undo()).rejects.toThrow('gone');
    expect(stack.canRedo).toBe(false);
    await stack.undo();
    expect(log).toEqual(['undo ok']);
  });

  it('announces pushes and undo/redo on the bus', async () => {
    const bus = createEventBus<DomainEventMap>();
    const seen: string[] = [];
    bus.on('undo.pushed', (event) => seen.push(`pushed ${event.kind}`));
    bus.on('undo.performed', (event) => seen.push(`${event.direction} ${event.kind}`));
    const stack = createUndoStack(bus);
    stack.push({
      kind: 'task_deleted',
      undo: () => Promise.resolve(),
      redo: () => Promise.resolve(),
    });
    await stack.undo();
    await stack.redo();
    expect(seen).toEqual(['pushed task_deleted', 'undo task_deleted', 'redo task_deleted']);
  });

  it('notifies subscribers whenever the state changes', async () => {
    const stack = createUndoStack();
    const listener = vi.fn();
    const off = stack.subscribe(listener);
    const before = stack.getVersion();
    stack.push({
      kind: 'task_edited',
      undo: () => Promise.resolve(),
      redo: () => Promise.resolve(),
    });
    await stack.undo();
    expect(listener).toHaveBeenCalled();
    expect(stack.getVersion()).toBeGreaterThan(before);
    off();
    listener.mockClear();
    stack.clear();
    expect(listener).not.toHaveBeenCalled();
  });
});
