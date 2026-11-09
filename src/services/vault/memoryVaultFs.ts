/**
 * An in-memory `VaultFs`: stands in outside Tauri (browser preview) and in tests. It applies the
 * same guard rules as the Rust side (`guard.ts`), so "never writes outside the app folder" can be
 * tested without a disk. The `external*` helpers simulate another program (Obsidian) editing files.
 */
import { basename, dirname } from '@/domain/notes/paths';
import type { VaultEntry } from '@/domain/notes/tree';
import { isIgnoredPath, isWritable, normalizeRel } from './guard';
import {
  VaultError,
  type VaultChange,
  type VaultFileRead,
  type VaultFs,
  type VaultInfo,
} from './vaultFs';

interface MemFile {
  bytes: Uint8Array;
  mtime: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface MemoryVaultFs extends VaultFs {
  /** Every file path (not folders), sorted. */
  files(): string[];
  text(path: string): string | undefined;
  /** Another program writes a file: no guard, emits a change when watching. */
  externalWrite(path: string, content: string | Uint8Array): void;
  externalDelete(path: string): void;
  externalRename(from: string, to: string): void;
  /** Every write the app made, for assertions: (operation, path). */
  readonly log: { op: string; path: string }[];
  /** Changes emitted so far. */
  emit(changes: VaultChange[]): void;
}

export function createMemoryVaultFs(seed: Record<string, string> = {}): MemoryVaultFs {
  const files = new Map<string, MemFile>();
  const dirs = new Set<string>();
  const handlers = new Set<(changes: VaultChange[]) => void>();
  const log: { op: string; path: string }[] = [];
  let writePrefix = '';
  let rootName = 'vault';
  let watching = false;
  let clock = 1_700_000_000_000;
  const tick = (): number => {
    clock += 1000;
    return clock;
  };

  const ensureDirs = (path: string): void => {
    let dir = dirname(path);
    while (dir !== '') {
      dirs.add(dir);
      dir = dirname(dir);
    }
  };
  const put = (path: string, content: string | Uint8Array): number => {
    const bytes = typeof content === 'string' ? encoder.encode(content) : content;
    const mtime = tick();
    files.set(path, { bytes, mtime });
    ensureDirs(path);
    return mtime;
  };
  for (const [path, content] of Object.entries(seed)) put(path, content);

  const writable = (raw: string): string => {
    const rel = normalizeRel(raw);
    if (!isWritable(rel, writePrefix)) throw new VaultError('read_only', `read_only: ${rel}`);
    return rel;
  };
  const emit = (changes: VaultChange[]): void => {
    if (!watching) return;
    const visible = changes.filter((c) => !isIgnoredPath(c.path));
    if (visible.length === 0) return;
    for (const handler of handlers) handler(visible);
  };

  const info = (): VaultInfo => ({
    root: `memory://${rootName}`,
    writePrefix,
    name: rootName,
    hasObsidian: files.has('.obsidian/app.json'),
  });

  const fs: MemoryVaultFs = {
    log,
    emit,
    files: () => [...files.keys()].sort(),
    text: (path) => {
      const file = files.get(path);
      return file ? decoder.decode(file.bytes) : undefined;
    },
    externalWrite(path, content) {
      put(path, content);
      emit([{ path, state: 'present' }]);
    },
    externalDelete(path) {
      files.delete(path);
      emit([{ path, state: 'missing' }]);
    },
    externalRename(from, to) {
      const file = files.get(from);
      if (!file) return;
      files.delete(from);
      files.set(to, { ...file, mtime: tick() });
      ensureDirs(to);
      emit([
        { path: from, state: 'missing' },
        { path: to, state: 'present' },
      ]);
    },

    configure: ({ builtin, root, appFolder }) => {
      writePrefix = builtin ? '' : normalizeRel(appFolder, true);
      rootName = builtin ? 'vault' : basename((root ?? 'vault').replace(/\\/g, '/')) || 'vault';
      watching = false;
      if (writePrefix !== '') dirs.add(writePrefix);
      return Promise.resolve(info());
    },
    probe: (root) =>
      Promise.resolve({
        root,
        writePrefix: '',
        name: basename(root.replace(/\\/g, '/')) || 'vault',
        hasObsidian: files.has('.obsidian/app.json'),
        dailyNotesConfig:
          decoder.decode(files.get('.obsidian/daily-notes.json')?.bytes ?? new Uint8Array()) ||
          null,
      }),

    scan: () => {
      const out: VaultEntry[] = [];
      for (const dir of dirs) {
        if (!isIgnoredPath(dir)) out.push({ path: dir, size: 0, mtime: 0, dir: true });
      }
      for (const [path, file] of files) {
        if (isIgnoredPath(path)) continue;
        out.push({ path, size: file.bytes.length, mtime: file.mtime, dir: false });
      }
      return Promise.resolve(out.sort((a, b) => a.path.localeCompare(b.path)));
    },
    stat: (raw) => {
      const path = normalizeRel(raw);
      const file = files.get(path);
      if (file)
        return Promise.resolve({ path, size: file.bytes.length, mtime: file.mtime, dir: false });
      if (dirs.has(path)) return Promise.resolve({ path, size: 0, mtime: 0, dir: true });
      return Promise.resolve(null);
    },
    read: (raw) => {
      const path = normalizeRel(raw);
      const file = files.get(path);
      if (!file) return Promise.reject(new VaultError('not_found', `not_found: ${path}`));
      return Promise.resolve({ content: decoder.decode(file.bytes), mtime: file.mtime });
    },
    readMany: (paths) =>
      Promise.resolve(
        paths.map((raw): VaultFileRead => {
          try {
            const path = normalizeRel(raw);
            const file = files.get(path);
            if (!file) return { path: raw, content: null, mtime: 0, error: `not_found: ${raw}` };
            return { path, content: decoder.decode(file.bytes), mtime: file.mtime, error: null };
          } catch (error) {
            return { path: raw, content: null, mtime: 0, error: String(error) };
          }
        }),
      ),
    readBytes: (raw) => {
      const path = normalizeRel(raw);
      const file = files.get(path);
      if (!file) return Promise.reject(new VaultError('not_found', `not_found: ${path}`));
      return Promise.resolve(file.bytes);
    },
    write: (raw, content, expectedMtime) => {
      try {
        const path = writable(raw);
        const existing = files.get(path);
        if (existing && expectedMtime !== undefined && existing.mtime !== expectedMtime) {
          throw new VaultError('conflict', `conflict: ${path}`);
        }
        log.push({ op: 'write', path });
        return Promise.resolve({ mtime: put(path, content) });
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    rewriteExternal: (raw, content, expectedMtime) => {
      try {
        const path = normalizeRel(raw);
        const existing = files.get(path);
        if (!path.toLowerCase().endsWith('.md') || !existing || isIgnoredPath(path)) {
          throw new VaultError('read_only', `read_only: ${path}`);
        }
        if (expectedMtime !== undefined && existing.mtime !== expectedMtime) {
          throw new VaultError('conflict', `conflict: ${path}`);
        }
        log.push({ op: 'rewrite_external', path });
        return Promise.resolve({ mtime: put(path, content) });
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    writeBytes: (raw, bytes) => {
      try {
        const path = writable(raw);
        log.push({ op: 'write_bytes', path });
        return Promise.resolve({ mtime: put(path, bytes) });
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    mkdir: (raw) => {
      try {
        const path = writable(raw);
        log.push({ op: 'mkdir', path });
        dirs.add(path);
        ensureDirs(path);
        return Promise.resolve();
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    rename: (fromRaw, toRaw) => {
      try {
        const from = writable(fromRaw);
        const to = writable(toRaw);
        const lowerTo = to.toLowerCase();
        const clash = [...files.keys()].some(
          (p) => p.toLowerCase() === lowerTo && p.toLowerCase() !== from.toLowerCase(),
        );
        if (clash) throw new VaultError('exists', `exists: ${to}`);
        log.push({ op: 'rename', path: `${from} -> ${to}` });
        const moved: VaultChange[] = [];
        if (files.has(from)) {
          const file = files.get(from);
          files.delete(from);
          if (file) files.set(to, file);
          moved.push({ path: from, state: 'missing' }, { path: to, state: 'present' });
        } else if (dirs.has(from)) {
          const prefix = `${from}/`;
          for (const [path, file] of [...files]) {
            if (path.startsWith(prefix)) {
              files.delete(path);
              files.set(`${to}/${path.slice(prefix.length)}`, file);
              moved.push(
                { path, state: 'missing' },
                { path: `${to}/${path.slice(prefix.length)}`, state: 'present' },
              );
            }
          }
          for (const dir of [...dirs]) {
            if (dir === from || dir.startsWith(prefix)) {
              dirs.delete(dir);
              dirs.add(`${to}${dir.slice(from.length)}`);
            }
          }
        } else {
          throw new VaultError('not_found', `not_found: ${from}`);
        }
        ensureDirs(to);
        return Promise.resolve();
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    trash: (raw) => {
      try {
        const path = writable(raw);
        const file = files.get(path);
        if (!file) throw new VaultError('not_found', `not_found: ${path}`);
        log.push({ op: 'trash', path });
        files.delete(path);
        const target = `${writePrefix === '' ? '' : `${writePrefix}/`}.trash/${tick()}-${basename(path)}`;
        files.set(target, file);
        return Promise.resolve(target);
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    listTrash: () =>
      Promise.resolve(
        [...files.entries()]
          .filter(([path]) => path.split('/').includes('.trash'))
          .map(([path, file]) => ({
            path,
            size: file.bytes.length,
            mtime: file.mtime,
            dir: false,
          })),
      ),
    reveal: () => Promise.resolve(),
    openExternal: () => Promise.resolve(),
    watchStart: () => {
      watching = true;
      return Promise.resolve();
    },
    watchStop: () => {
      watching = false;
      return Promise.resolve();
    },
    onChanged: (handler) => {
      handlers.add(handler);
      return Promise.resolve(() => {
        handlers.delete(handler);
      });
    },
  };

  return fs;
}
