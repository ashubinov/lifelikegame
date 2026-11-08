/**
 * In-memory undo/redo stack (docs/01-architecture.md §10): the last 50 UI-level actions.
 *
 * An action that supports undo pushes an entry holding the closures that reverse and
 * re-apply it. Entries are built from the data the action changed, so undoing never has to
 * guess. A new action clears the redo history.
 */
import type { EventBus, DomainEventMap, UndoKind } from './bus';

export interface UndoEntry {
  kind: UndoKind;
  /** Interpolation values for the label shown in toasts (e.g. the task title). */
  params?: Record<string, string | number>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

export interface UndoStack {
  push(entry: UndoEntry): void;
  /** Reverses the latest action. Resolves `null` when there is nothing to undo. */
  undo(): Promise<UndoEntry | null>;
  redo(): Promise<UndoEntry | null>;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  clear(): void;
  /** For `useSyncExternalStore`. */
  subscribe(listener: () => void): () => void;
  /** Changes on every push/undo/redo/clear. */
  getVersion(): number;
}

export const UNDO_LIMIT = 50;

export function createUndoStack(
  bus?: EventBus<DomainEventMap>,
  limit: number = UNDO_LIMIT,
): UndoStack {
  const undoable: UndoEntry[] = [];
  const redoable: UndoEntry[] = [];
  const listeners = new Set<() => void>();
  let version = 0;
  // Undo/redo run one at a time, even if the user hammers Ctrl+Z.
  let queue: Promise<unknown> = Promise.resolve();

  const changed = (): void => {
    version += 1;
    for (const listener of [...listeners]) listener();
  };

  async function run(
    from: UndoEntry[],
    to: UndoEntry[],
    direction: 'undo' | 'redo',
  ): Promise<UndoEntry | null> {
    const entry = from.pop();
    if (!entry) return null;
    changed();
    // The entry was popped already, so one that fails (its data changed underneath) is
    // dropped rather than retried forever.
    await (direction === 'undo' ? entry.undo() : entry.redo());
    to.push(entry);
    changed();
    bus?.emit({
      type: 'undo.performed',
      direction,
      kind: entry.kind,
      params: entry.params ?? {},
    });
    return entry;
  }

  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const next = queue.then(job, job);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    push(entry) {
      undoable.push(entry);
      if (undoable.length > limit) undoable.shift();
      redoable.length = 0;
      changed();
      bus?.emit({ type: 'undo.pushed', kind: entry.kind, params: entry.params ?? {} });
    },
    undo: () => enqueue(() => run(undoable, redoable, 'undo')),
    redo: () => enqueue(() => run(redoable, undoable, 'redo')),
    get canUndo() {
      return undoable.length > 0;
    },
    get canRedo() {
      return redoable.length > 0;
    },
    clear() {
      undoable.length = 0;
      redoable.length = 0;
      changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getVersion: () => version,
  };
}
