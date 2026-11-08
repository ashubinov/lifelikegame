/**
 * Minimal in-app hotkey registry (docs/features/notifications-tray-hotkeys.md). M9 adds
 * rebinding and the cheat sheet on top; the matching rules live in `domain/hotkeys.ts`.
 *
 * Shortcuts are scope-aware: bare keys do nothing inside text fields, while combos with
 * Ctrl/Alt/Cmd keep working there.
 */
import {
  hasCommandModifier,
  isTypingTarget,
  matchesCombo,
  parseCombo,
  type KeyCombo,
  type Platform,
} from '@/domain/hotkeys';
import { logger } from './logger';

export interface HotkeyDefinition {
  /** Stable action id, e.g. `palette.toggle`. */
  id: string;
  /** e.g. `mod+k`. `mod` is Ctrl on Windows. */
  combo: string;
  handler: (event: KeyboardEvent) => void;
  /** Fire even while a text field has focus (default: only combos with a command modifier). */
  allowInInput?: boolean;
  /**
   * Never fire while a text field has focus, even for combos with a command modifier. For
   * shortcuts the field itself owns, such as Ctrl+Z (the field's own undo).
   */
  skipInInput?: boolean;
}

interface Registered {
  definition: HotkeyDefinition;
  combo: KeyCombo;
}

const registry = new Map<string, Registered>();
let installed = false;

export function detectPlatform(): Platform {
  return typeof navigator !== 'undefined' && /mac/i.test(navigator.platform) ? 'mac' : 'windows';
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing) return;
  const typing = isTypingTarget(event.target as HTMLElement | null);
  for (const { definition, combo } of registry.values()) {
    if (!matchesCombo(combo, event)) continue;
    if (typing && definition.skipInInput) continue;
    if (typing && !definition.allowInInput && !hasCommandModifier(combo)) continue;
    event.preventDefault();
    definition.handler(event);
    return;
  }
}

function sync(): void {
  const shouldInstall = registry.size > 0;
  if (shouldInstall && !installed) window.addEventListener('keydown', onKeyDown);
  if (!shouldInstall && installed) window.removeEventListener('keydown', onKeyDown);
  installed = shouldInstall;
}

/** Registers a shortcut. Returns an unregister function. A duplicate id replaces the old one. */
export function registerHotkey(definition: HotkeyDefinition): () => void {
  const combo = parseCombo(definition.combo, detectPlatform());
  for (const other of registry.values()) {
    const same = JSON.stringify(other.combo) === JSON.stringify(combo);
    if (same && other.definition.id !== definition.id) {
      logger.warn('hotkey conflict', {
        combo: definition.combo,
        a: other.definition.id,
        b: definition.id,
      });
    }
  }
  registry.set(definition.id, { definition, combo });
  sync();
  return () => {
    if (registry.get(definition.id)?.definition === definition) registry.delete(definition.id);
    sync();
  };
}
