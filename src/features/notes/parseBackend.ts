/**
 * Where notes are parsed. Big scans go to a Web Worker so the UI stays responsive; a single save
 * is parsed inline. Tests use the inline backend.
 */
import { parseNote, type ParsedNote } from '@/domain/notes/parse';

export interface ParseItem {
  path: string;
  content: string;
}

export interface ParseBackend {
  parse(items: readonly ParseItem[]): Promise<ParsedNote[]>;
  dispose(): void;
}

export function createInlineParser(): ParseBackend {
  return {
    parse: (items) => Promise.resolve(items.map((item) => parseNote(item.path, item.content))),
    dispose: () => undefined,
  };
}

interface WorkerReply {
  id: number;
  notes?: ParsedNote[];
  error?: string;
}

/** Parses in `parse.worker.ts`; falls back to inline parsing where workers are unavailable. */
export function createWorkerParser(): ParseBackend {
  if (typeof Worker === 'undefined') return createInlineParser();
  const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
  let nextId = 1;
  const pending = new Map<
    number,
    { resolve: (v: ParsedNote[]) => void; reject: (e: Error) => void }
  >();
  worker.onmessage = (event: MessageEvent<WorkerReply>) => {
    const entry = pending.get(event.data.id);
    if (!entry) return;
    pending.delete(event.data.id);
    if (event.data.error !== undefined) entry.reject(new Error(event.data.error));
    else entry.resolve(event.data.notes ?? []);
  };
  worker.onerror = (event) => {
    for (const entry of pending.values()) entry.reject(new Error(event.message));
    pending.clear();
  };
  return {
    parse: (items) =>
      new Promise((resolve, reject) => {
        const id = nextId;
        nextId += 1;
        pending.set(id, { resolve, reject });
        worker.postMessage({ id, items });
      }),
    dispose: () => {
      worker.terminate();
    },
  };
}
