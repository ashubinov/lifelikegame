/**
 * `VaultFs` over the Rust `vault_*` commands (src-tauri/src/commands/vault.rs). The webview never
 * sees an absolute path except for display, and Rust enforces the write rules.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { VaultEntry } from '@/domain/notes/tree';
import {
  toVaultError,
  type VaultChange,
  type VaultFileRead,
  type VaultFs,
  type VaultInfo,
} from './vaultFs';

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw toVaultError(error);
  }
}

export function createTauriVaultFs(): VaultFs {
  return {
    configure: ({ builtin, root, appFolder }) =>
      call<VaultInfo>('vault_configure', { builtin, root, appFolder }),
    probe: (root) => call<VaultInfo>('vault_probe', { root }),
    scan: () => call<VaultEntry[]>('vault_scan'),
    stat: (path) => call<VaultEntry | null>('vault_stat', { path }),
    read: async (path) => {
      const result = await call<VaultFileRead>('vault_read', { path });
      return { content: result.content ?? '', mtime: result.mtime };
    },
    readMany: (paths) => call<VaultFileRead[]>('vault_read_many', { paths }),
    readBytes: async (path) => {
      const data = await call<ArrayBuffer>('vault_read_bytes', { path });
      return new Uint8Array(data);
    },
    write: (path, content, expectedMtime) =>
      call('vault_write', { path, content, expectedMtime: expectedMtime ?? null }),
    rewriteExternal: (path, content, expectedMtime) =>
      call('vault_rewrite_external', { path, content, expectedMtime: expectedMtime ?? null }),
    writeBytes: async (path, bytes) => {
      try {
        return await invoke<{ mtime: number }>('vault_write_bytes', bytes, {
          headers: { 'x-vault-path': encodeURIComponent(path) },
        });
      } catch (error) {
        throw toVaultError(error);
      }
    },
    mkdir: (path) => call('vault_mkdir', { path }),
    rename: (from, to) => call('vault_rename', { from, to }),
    trash: (path) => call<string>('vault_trash', { path }),
    listTrash: () => call<VaultEntry[]>('vault_list_trash'),
    reveal: (path) => call('vault_reveal', { path }),
    openExternal: (path) => call('vault_open_external', { path }),
    watchStart: () => call('vault_watch_start'),
    watchStop: () => call('vault_watch_stop'),
    onChanged: async (handler) => {
      const unlisten = await listen<VaultChange[]>('vault://changed', (event) => {
        handler(event.payload);
      });
      return unlisten;
    },
  };
}
