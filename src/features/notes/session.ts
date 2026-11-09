/**
 * The editor session: which notes are open, their text, autosave and what happens when a file
 * changes on disk under an open editor (docs/features/notes-and-graph.md — Editor, Acceptance:
 * "External edits appear within 1 s without losing unsaved local edits").
 */
import type { DomainEventMap, EventBus } from '@/services/bus';
import { toVaultError } from '@/services/vault/vaultFs';
import type { NotesService } from './service';
import type { NoteBuffer } from './store';
import { isDirty, useNotesUi } from './store';

export interface EditorSessionDeps {
  notes: Pick<NotesService, 'readNote' | 'saveNote'>;
  bus: EventBus<DomainEventMap>;
  /** Called (debounced) with the open tabs, to remember them across restarts. */
  persist?: (tabs: string[], active: string | null) => void;
  saveDelayMs?: number;
  /** Whether the vault still has this note (used when restoring tabs). */
  exists?: (path: string) => boolean;
}

export function createEditorSession(deps: EditorSessionDeps) {
  const delay = deps.saveDelayMs ?? 500;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let persistTimer: ReturnType<typeof setTimeout> | undefined;
  const ui = () => useNotesUi.getState();

  function persist(): void {
    if (!deps.persist) return;
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      const { tabs, active } = ui();
      deps.persist?.(tabs, active);
    }, 500);
  }

  async function load(path: string): Promise<void> {
    const existing = ui().buffers[path];
    if (existing && existing.status !== 'error') return;
    const loading: NoteBuffer = {
      path,
      text: '',
      savedText: '',
      mtime: 0,
      readOnly: true,
      status: 'loading',
      saving: false,
      conflict: false,
      diskText: null,
      error: null,
    };
    ui().putBuffer(loading);
    try {
      const note = await deps.notes.readNote(path);
      ui().patchBuffer(path, {
        text: note.content,
        savedText: note.content,
        mtime: note.mtime,
        readOnly: note.readOnly,
        status: 'ready',
      });
    } catch (error) {
      const code = toVaultError(error).code;
      ui().patchBuffer(path, {
        status: code === 'not_found' ? 'missing' : 'error',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** Opens a note in a tab (or switches to it). */
  async function open(path: string): Promise<void> {
    const { tabs } = ui();
    ui().setTabs(tabs.includes(path) ? tabs : [...tabs, path], path);
    persist();
    await load(path);
  }

  async function activate(path: string): Promise<void> {
    ui().setTabs(ui().tabs, path);
    persist();
    await load(path);
  }

  async function save(path: string): Promise<void> {
    const timer = timers.get(path);
    if (timer) clearTimeout(timer);
    timers.delete(path);
    const buffer = ui().buffers[path];
    if (
      !buffer ||
      buffer.readOnly ||
      buffer.status !== 'ready' ||
      buffer.conflict ||
      !isDirty(buffer)
    )
      return;
    if (buffer.saving) {
      schedule(path);
      return;
    }
    ui().patchBuffer(path, { saving: true });
    const text = buffer.text;
    try {
      const saved = await deps.notes.saveNote(path, text, buffer.mtime);
      ui().patchBuffer(path, { savedText: text, mtime: saved.mtime, saving: false, error: null });
    } catch (error) {
      const vaultError = toVaultError(error);
      if (vaultError.code === 'conflict') {
        const disk = await deps.notes.readNote(path).catch(() => null);
        ui().patchBuffer(path, { saving: false, conflict: true, diskText: disk?.content ?? null });
      } else {
        ui().patchBuffer(path, { saving: false, error: vaultError.message });
      }
    }
    const after = ui().buffers[path];
    if (after && isDirty(after) && !after.conflict && !after.error) schedule(path);
  }

  function schedule(path: string): void {
    const previous = timers.get(path);
    if (previous) clearTimeout(previous);
    timers.set(
      path,
      setTimeout(() => {
        void save(path);
      }, delay),
    );
  }

  /** Called by the editor on every change. */
  function edit(path: string, text: string): void {
    const buffer = ui().buffers[path];
    if (!buffer || buffer.readOnly || buffer.text === text) return;
    ui().patchBuffer(path, { text, error: null });
    schedule(path);
  }

  async function flushAll(): Promise<void> {
    await Promise.all(Object.keys(ui().buffers).map((path) => save(path)));
  }

  function close(path: string): void {
    void save(path);
    const { tabs, active } = ui();
    const index = tabs.indexOf(path);
    const next = tabs.filter((tab) => tab !== path);
    const nextActive = active === path ? (next[Math.min(index, next.length - 1)] ?? null) : active;
    ui().setTabs(next, nextActive);
    // Keep the buffer until the save finished, then free the memory.
    setTimeout(() => {
      if (!ui().tabs.includes(path)) ui().dropBuffer(path);
    }, 1500);
    persist();
    if (nextActive) void load(nextActive);
  }

  /** Discards local edits and takes the file as it is on disk. */
  async function reload(path: string): Promise<void> {
    const timer = timers.get(path);
    if (timer) clearTimeout(timer);
    timers.delete(path);
    try {
      const note = await deps.notes.readNote(path);
      ui().patchBuffer(path, {
        text: note.content,
        savedText: note.content,
        mtime: note.mtime,
        readOnly: note.readOnly,
        status: 'ready',
        conflict: false,
        diskText: null,
        error: null,
      });
    } catch (error) {
      ui().patchBuffer(path, {
        status: 'missing',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** Keeps the local text and overwrites the file with it. */
  async function keepMine(path: string): Promise<void> {
    const disk = await deps.notes.readNote(path).catch(() => null);
    ui().patchBuffer(path, { conflict: false, diskText: null, mtime: disk?.mtime ?? 0 });
    await save(path);
  }

  async function onExternal(path: string): Promise<void> {
    const buffer = ui().buffers[path];
    if (buffer?.status !== 'ready') return;
    const disk = await deps.notes.readNote(path).catch(() => null);
    if (!disk) return;
    if (disk.content === buffer.text) {
      ui().patchBuffer(path, {
        savedText: disk.content,
        mtime: disk.mtime,
        conflict: false,
        diskText: null,
      });
    } else if (!isDirty(buffer)) {
      ui().patchBuffer(path, {
        text: disk.content,
        savedText: disk.content,
        mtime: disk.mtime,
        conflict: false,
        diskText: null,
      });
    } else {
      ui().patchBuffer(path, { conflict: true, diskText: disk.content });
    }
  }

  /** Restores the tabs of the last session (only notes that still exist). */
  async function restore(tabs: readonly string[], active: string | null): Promise<void> {
    const alive = tabs.filter((path) => deps.exists?.(path) ?? true);
    const current = active && alive.includes(active) ? active : (alive[0] ?? null);
    ui().setTabs(alive, current);
    if (current) await load(current);
  }

  function start(): () => void {
    const offs = [
      deps.bus.on('note.external_change', ({ path }) => {
        void onExternal(path);
      }),
      deps.bus.on('note.deleted', ({ path }) => {
        const buffer = ui().buffers[path];
        if (buffer && ui().tabs.includes(path)) ui().patchBuffer(path, { status: 'missing' });
      }),
      deps.bus.on('note.renamed', ({ from, to }) => {
        const timer = timers.get(from);
        if (timer) {
          clearTimeout(timer);
          timers.delete(from);
        }
        ui().moveBuffer(from, to);
        persist();
      }),
    ];
    return () => {
      for (const off of offs) off();
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }

  /** Stops listening and cancels pending saves (tests, hot reload). */
  let stopListening: (() => void) | undefined;
  const startOnce = (): (() => void) => {
    stopListening = start();
    return stopListening;
  };
  return {
    open,
    activate,
    close,
    edit,
    save,
    flushAll,
    reload,
    keepMine,
    restore,
    start: startOnce,
    stop: () => {
      stopListening?.();
      stopListening = undefined;
    },
    load,
  };
}

export type EditorSession = ReturnType<typeof createEditorSession>;
