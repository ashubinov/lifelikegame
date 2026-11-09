/**
 * Thin wrappers over desktop-only Tauri APIs, so UI code stays platform-free
 * (docs/01-architecture.md §2).
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';

/** `false` in a plain browser (tests, previews). */
export function isDesktopApp(): boolean {
  return isTauri();
}

/** The system folder picker; `null` when cancelled (or outside the desktop app). */
export async function chooseFolder(): Promise<string | null> {
  if (!isTauri()) return null;
  const picked = await open({ directory: true, multiple: false });
  return typeof picked === 'string' ? picked : null;
}

/**
 * Lets the user pick where to save a text file and writes it there. The dialog and the write
 * both happen in Rust (the frontend never supplies a path). Returns the saved path, or `null` when
 * the dialog was cancelled or the app runs outside the desktop shell.
 */
export async function saveTextFile(defaultName: string, contents: string): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>('export_text_file', { defaultName, contents });
}
