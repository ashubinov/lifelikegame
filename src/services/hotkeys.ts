/**
 * The in-app hotkey registry (docs/features/notifications-tray-hotkeys.md "In-app hotkeys").
 *
 * Handlers register by action id; the key they answer to comes from the catalog
 * (`domain/hotkeyCatalog.ts`) with the user's changes from `hotkeys.bindings` applied
 * (`setHotkeyBindings`), so rebinding never touches the code that registers a handler. A
 * definition may still carry its own `combo` for shortcuts outside the catalog.
 *
 * Sequences (`g t`: G, then T within 1.2 s) are supported. Shortcuts are scope-aware: bare keys
 * do nothing inside text fields, while combos with Ctrl/Alt/Cmd keep working there.
 */
import { effectiveBindings, parseSequence } from '@/domain/hotkeyCatalog';
import {
  hasCommandModifier,
  isTypingTarget,
  matchesCombo,
  type KeyCombo,
  type KeyEventLike,
  type Platform,
} from '@/domain/hotkeys';
import { logger } from './logger';

export interface HotkeyDefinition {
  /** Stable action id, e.g. `palette.toggle` (a catalog id, or any id with its own `combo`). */
  id: string;
  /** Overrides the catalog, e.g. `mod+k`. `mod` is Ctrl on Windows. */
  combo?: string;
  handler: (event: KeyboardEvent) => void;
  /** Fire even while a text field has focus (default: only combos with a command modifier). */
  allowInInput?: boolean;
  /**
   * Never fire while a text field has focus, even for combos with a command modifier. For
   * shortcuts the field itself owns, such as Ctrl+Z (the field's own undo).
   */
  skipInInput?: boolean;
}

/** How long the second key of a sequence is awaited. */
export const SEQUENCE_TIMEOUT_MS = 1200;

const registry = new Map<string, HotkeyDefinition>();
let bindings = effectiveBindings({});
let installed = false;
let pending: { chords: KeyCombo[]; at: number } | null = null;
const listeners = new Set<() => void>();

export function detectPlatform(): Platform {
  return typeof navigator !== 'undefined' && /mac/i.test(navigator.platform) ? 'mac' : 'windows';
}

/** Applies the user's bindings (`hotkeys.bindings`). */
export function setHotkeyBindings(overrides: Readonly<Record<string, string>>): void {
  bindings = effectiveBindings(overrides);
  pending = null;
  for (const listener of listeners) listener();
}

/** The combo an action answers to now (`''` = none). */
export function bindingOf(id: string): string {
  return bindings.get(id) ?? '';
}

/** Subscribes to binding changes (the cheat sheet and settings re-render). */
export function onBindingsChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function comboOf(definition: HotkeyDefinition): KeyCombo[] | null {
  const combo = definition.combo ?? bindings.get(definition.id) ?? '';
  if (!combo) return null;
  try {
    return parseSequence(combo, detectPlatform());
  } catch {
    logger.warn('invalid hotkey', { id: definition.id, combo });
    return null;
  }
}

/** Whether a key event is the (single-chord) shortcut of an action — for list rows and widgets. */
export function matchesAction(id: string, event: KeyEventLike): boolean {
  const combo = bindings.get(id);
  if (!combo) return false;
  try {
    const chords = parseSequence(combo, detectPlatform());
    const [first] = chords;
    return chords.length === 1 && first !== undefined && matchesCombo(first, event);
  } catch {
    return false;
  }
}

function allowed(definition: HotkeyDefinition, first: KeyCombo, typing: boolean): boolean {
  if (!typing) return true;
  if (definition.skipInInput) return false;
  return definition.allowInInput === true || hasCommandModifier(first);
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing) return;
  if (isSuspended()) return;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return;
  const typing = isTypingTarget(event.target as HTMLElement | null);
  const now = Date.now();
  const entries: { definition: HotkeyDefinition; chords: KeyCombo[] }[] = [];
  for (const definition of registry.values()) {
    const chords = comboOf(definition);
    if (chords) entries.push({ definition, chords });
  }

  // The next key of a sequence that has begun.
  if (pending && now - pending.at <= SEQUENCE_TIMEOUT_MS) {
    const step = pending.chords.length;
    const prefix = pending.chords;
    const continuing = entries.filter(({ chords }) => {
      const next = chords[step];
      return (
        next !== undefined &&
        prefix.every((chord, i) => JSON.stringify(chord) === JSON.stringify(chords[i])) &&
        matchesCombo(next, event)
      );
    });
    if (continuing.length > 0) {
      event.preventDefault();
      const done = continuing.find(({ chords }) => chords.length === step + 1);
      if (done) {
        pending = null;
        done.definition.handler(event);
      } else {
        const next = continuing[0]?.chords[step];
        pending = next ? { chords: [...prefix, next], at: now } : null;
      }
      return;
    }
  }
  pending = null;

  for (const { definition, chords } of entries) {
    const [first] = chords;
    if (!first || chords.length !== 1 || !matchesCombo(first, event)) continue;
    if (!allowed(definition, first, typing)) continue;
    event.preventDefault();
    definition.handler(event);
    return;
  }
  // The first key of a sequence.
  const starts = entries.find(({ definition, chords }) => {
    const [first] = chords;
    return (
      chords.length > 1 &&
      first !== undefined &&
      matchesCombo(first, event) &&
      allowed(definition, first, typing)
    );
  });
  if (starts?.chords[0]) {
    event.preventDefault();
    pending = { chords: [starts.chords[0]], at: now };
  }
}

let isSuspended: () => boolean = () => false;

/** While `gate()` is true no in-app shortcut fires (the app-lock screen is up). */
export function setHotkeyGate(gate: () => boolean): void {
  isSuspended = gate;
}

function sync(): void {
  const shouldInstall = registry.size > 0;
  if (shouldInstall && !installed) window.addEventListener('keydown', onKeyDown);
  if (!shouldInstall && installed) window.removeEventListener('keydown', onKeyDown);
  installed = shouldInstall;
}

/** Registers a shortcut. Returns an unregister function. A duplicate id replaces the old one. */
export function registerHotkey(definition: HotkeyDefinition): () => void {
  registry.set(definition.id, definition);
  sync();
  return () => {
    if (registry.get(definition.id) === definition) registry.delete(definition.id);
    sync();
  };
}

/** Test seam: forget every registration and binding. */
export function resetHotkeys(): void {
  registry.clear();
  bindings = effectiveBindings({});
  pending = null;
  sync();
}
