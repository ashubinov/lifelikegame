/**
 * Storage of avatar pictures in `<appData>/assets/avatars/` through the three small Rust
 * commands (`avatar_save`, `avatar_read`, `avatar_delete`). Outside Tauri (tests, plain browser
 * preview) an in-memory store stands in, so the UI can be exercised without a native host.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';

export interface AvatarStore {
  /** Stores encoded bytes and returns the new file name. */
  save(bytes: Uint8Array, extension: 'webp' | 'png' | 'jpg' | 'gif'): Promise<string>;
  read(name: string): Promise<Uint8Array | null>;
  remove(name: string): Promise<void>;
}

export function createMemoryAvatarStore(): AvatarStore {
  const files = new Map<string, Uint8Array>();
  let counter = 0;
  return {
    save(bytes, extension) {
      counter += 1;
      const name = `avatar-${String(counter)}.${extension}`;
      files.set(name, bytes);
      return Promise.resolve(name);
    },
    read: (name) => Promise.resolve(files.get(name) ?? null),
    remove(name) {
      files.delete(name);
      return Promise.resolve();
    },
  };
}

const tauriStore: AvatarStore = {
  save: (bytes, extension) =>
    invoke<string>('avatar_save', bytes, { headers: { 'x-avatar-ext': extension } }),
  async read(name) {
    try {
      return new Uint8Array(await invoke<ArrayBuffer>('avatar_read', { name }));
    } catch {
      return null;
    }
  },
  async remove(name) {
    await invoke('avatar_delete', { name });
  },
};

let override: AvatarStore | undefined;
let fallback: AvatarStore | undefined;

export function getAvatarStore(): AvatarStore {
  if (override) return override;
  if (isTauri()) return tauriStore;
  fallback ??= createMemoryAvatarStore();
  return fallback;
}

/** Test seam. */
export function setAvatarStore(store: AvatarStore | undefined): void {
  override = store;
}
