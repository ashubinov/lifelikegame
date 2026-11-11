/**
 * Background images and videos stored by the Rust `background_*` commands
 * (`src-tauri/src/commands/backgrounds.rs`). Outside the desktop shell nothing is stored.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';

export const backgroundFiles = {
  available: (): boolean => isTauri(),

  /** Copies the picked file into `<appData>/assets/backgrounds/`; returns its stored name. */
  async save(file: File): Promise<string> {
    const ext = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase();
    const bytes = new Uint8Array(await file.arrayBuffer());
    return invoke<string>('background_save', bytes, { headers: { 'x-background-ext': ext } });
  },

  read: (name: string): Promise<ArrayBuffer> => invoke<ArrayBuffer>('background_read', { name }),

  async remove(name: string): Promise<void> {
    if (!name || !isTauri()) return;
    await invoke('background_delete', { name });
  },
};
