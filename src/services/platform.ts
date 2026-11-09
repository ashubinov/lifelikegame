/**
 * Thin wrappers over desktop-only Tauri APIs, so UI code stays platform-free
 * (docs/01-architecture.md §2).
 */
import { isTauri } from '@tauri-apps/api/core';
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
