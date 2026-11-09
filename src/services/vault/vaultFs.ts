/**
 * The vault's file system as the app sees it (docs/obsidian.md). The real implementation talks to
 * the Rust `vault_*` commands (`tauriVaultFs.ts`); tests use a Node implementation with the same
 * guard rules (`tests/utils/nodeVaultFs.ts`).
 *
 * All paths are relative to the vault root and use forward slashes.
 */
import type { VaultEntry } from '@/domain/notes/tree';

export type { VaultEntry };

export interface VaultInfo {
  /** Absolute root, for display only. */
  root: string;
  /** The folder the app may write to (`''` = the whole vault). */
  writePrefix: string;
  /** Folder name, used in `obsidian://open?vault=`. */
  name: string;
  hasObsidian: boolean;
  /** Text of `.obsidian/daily-notes.json`; filled by `probe` only. */
  dailyNotesConfig?: string | null;
}

export interface VaultFileRead {
  path: string;
  content: string | null;
  mtime: number;
  error: string | null;
}

export interface VaultChange {
  path: string;
  /** `present` = created or modified, `missing` = deleted (or the old name of a rename). */
  state: 'present' | 'missing';
}

export type VaultErrorCode =
  | 'invalid_path'
  | 'read_only'
  | 'not_found'
  | 'exists'
  | 'conflict'
  | 'too_large'
  | 'io'
  | 'no_vault'
  | 'unknown';

export class VaultError extends Error {
  constructor(
    readonly code: VaultErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'VaultError';
  }
}

const CODES: readonly VaultErrorCode[] = [
  'invalid_path',
  'read_only',
  'not_found',
  'exists',
  'conflict',
  'too_large',
  'io',
  'no_vault',
];

/** Rust errors arrive as `code: message`. */
export function toVaultError(error: unknown): VaultError {
  if (error instanceof VaultError) return error;
  const text = error instanceof Error ? error.message : String(error);
  const code = CODES.find((c) => text.startsWith(`${c}:`));
  return new VaultError(code ?? 'unknown', text);
}

export interface VaultFs {
  /** Opens a vault: the built-in one or the folder the user picked. Stops the old watcher. */
  configure(options: {
    builtin: boolean;
    root: string | null;
    appFolder: string;
  }): Promise<VaultInfo>;
  /** Looks at a folder without opening it. */
  probe(root: string): Promise<VaultInfo>;
  scan(): Promise<VaultEntry[]>;
  stat(path: string): Promise<VaultEntry | null>;
  read(path: string): Promise<{ content: string; mtime: number }>;
  readMany(paths: readonly string[]): Promise<VaultFileRead[]>;
  readBytes(path: string): Promise<Uint8Array>;
  /** Atomic write inside the app folder. `expectedMtime` makes it fail with `conflict`. */
  write(path: string, content: string, expectedMtime?: number): Promise<{ mtime: number }>;
  /** Replaces an existing `.md` file outside the app folder (after the user confirmed). */
  rewriteExternal(
    path: string,
    content: string,
    expectedMtime?: number,
  ): Promise<{ mtime: number }>;
  writeBytes(path: string, bytes: Uint8Array): Promise<{ mtime: number }>;
  mkdir(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** Moves to the app folder's `.trash`; returns the trash path. */
  trash(path: string): Promise<string>;
  listTrash(): Promise<VaultEntry[]>;
  reveal(path: string): Promise<void>;
  openExternal(path: string): Promise<void>;
  watchStart(): Promise<void>;
  watchStop(): Promise<void>;
  /** Subscribes to batches of file changes. Returns the unsubscribe function. */
  onChanged(handler: (changes: VaultChange[]) => void): Promise<() => void>;
}
