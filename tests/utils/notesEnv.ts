import type { AppEnv } from './renderApp';
import { resetNotesActions } from '@/features/notes/actions';
import { useNoteDialogs } from '@/features/notes/components/dialogsStore';
import { createInlineParser } from '@/features/notes/parseBackend';
import {
  createRuntime,
  setVaultRuntime,
  startVault,
  stopVault,
  useVaultStatus,
  type VaultRuntime,
} from '@/features/notes/runtime';
import { useNotesUi } from '@/features/notes/store';
import { useSettingsStore } from '@/features/settings/store';
import type { Settings } from '@/domain/settings/schema';
import { createMemoryVaultFs, type MemoryVaultFs } from '@/services/vault/memoryVaultFs';

export interface NotesEnv {
  fs: MemoryVaultFs;
  runtime: VaultRuntime;
  dispose: () => void;
}

/**
 * A vault on the in-memory file system wired into the app stack of `setupAppEnv`, opened and
 * scanned. `settings` are applied before the vault opens (e.g. an Obsidian vault).
 */
export async function setupNotesEnv(
  _env: AppEnv,
  files: Record<string, string> = {},
  settings: Partial<Settings> = {},
): Promise<NotesEnv> {
  useSettingsStore.getState().patch(settings);
  useNotesUi.setState({
    tabs: [],
    active: null,
    buffers: {},
    expanded: [],
    panelOpen: true,
    treeQuery: '',
    jump: null,
    openRequest: null,
  });
  useNoteDialogs.setState({ request: null });
  useVaultStatus.setState({ state: 'idle', info: null, error: null, notes: 0 });
  resetNotesActions();
  const fs = createMemoryVaultFs(files);
  const runtime = createRuntime(fs, createInlineParser());
  setVaultRuntime(runtime);
  await startVault();
  return {
    fs,
    runtime,
    dispose: () => {
      stopVault();
      setVaultRuntime(undefined);
      resetNotesActions();
    },
  };
}
