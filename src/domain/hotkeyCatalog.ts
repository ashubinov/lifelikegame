/**
 * Every rebindable shortcut of the app (docs/features/notifications-tray-hotkeys.md "In-app
 * hotkeys" and "Global hotkeys"). `hotkeys.bindings` stores only the user's changes
 * (action id → combo; an empty string means "no shortcut"). Pure.
 *
 * A combo is `mod+shift+k`; a sequence is chords separated by spaces, e.g. `g t` (press G, then T).
 */
import { parseCombo, type KeyCombo, type Platform } from './hotkeys';

export type HotkeyScope = 'app' | 'global';
export type HotkeyGroup = 'general' | 'navigation' | 'tasks' | 'focus' | 'global';

export interface HotkeyAction {
  id: string;
  scope: HotkeyScope;
  group: HotkeyGroup;
  defaultCombo: string;
}

export const HOTKEY_ACTIONS: readonly HotkeyAction[] = [
  { id: 'palette.toggle', scope: 'app', group: 'general', defaultCombo: 'mod+k' },
  { id: 'right-panel.toggle', scope: 'app', group: 'general', defaultCombo: 'mod+j' },
  { id: 'settings.open', scope: 'app', group: 'general', defaultCombo: 'mod+,' },
  { id: 'cheatsheet', scope: 'app', group: 'general', defaultCombo: 'shift+/' },
  { id: 'undo', scope: 'app', group: 'general', defaultCombo: 'mod+z' },
  { id: 'redo', scope: 'app', group: 'general', defaultCombo: 'mod+shift+z' },
  { id: 'redo.y', scope: 'app', group: 'general', defaultCombo: 'mod+y' },
  { id: 'task.new', scope: 'app', group: 'tasks', defaultCombo: 'n' },
  { id: 'task.new.mod', scope: 'app', group: 'tasks', defaultCombo: 'mod+n' },
  { id: 'notes.daily', scope: 'app', group: 'tasks', defaultCombo: 'mod+d' },
  { id: 'review.daily', scope: 'app', group: 'tasks', defaultCombo: '' },
  { id: 'focus.toggle', scope: 'app', group: 'focus', defaultCombo: 'f' },
  { id: 'focus.overlay', scope: 'app', group: 'focus', defaultCombo: '' },
  { id: 'go.today', scope: 'app', group: 'navigation', defaultCombo: 'g t' },
  { id: 'go.goals', scope: 'app', group: 'navigation', defaultCombo: 'g g' },
  { id: 'go.habits', scope: 'app', group: 'navigation', defaultCombo: 'g h' },
  { id: 'go.calendar', scope: 'app', group: 'navigation', defaultCombo: 'g c' },
  { id: 'go.skills', scope: 'app', group: 'navigation', defaultCombo: 'g s' },
  { id: 'go.achievements', scope: 'app', group: 'navigation', defaultCombo: 'g a' },
  { id: 'go.notes', scope: 'app', group: 'navigation', defaultCombo: 'g n' },
  { id: 'go.graph', scope: 'app', group: 'navigation', defaultCombo: 'g r' },
  { id: 'go.profile', scope: 'app', group: 'navigation', defaultCombo: 'g p' },
  { id: 'go.journal', scope: 'app', group: 'navigation', defaultCombo: 'g j' },
  { id: 'go.stats', scope: 'app', group: 'navigation', defaultCombo: 'g x' },
  { id: 'global.quick_add', scope: 'global', group: 'global', defaultCombo: 'mod+shift+space' },
  { id: 'global.toggle_window', scope: 'global', group: 'global', defaultCombo: 'mod+shift+l' },
];

export const HOTKEY_GROUPS: readonly HotkeyGroup[] = [
  'general',
  'tasks',
  'focus',
  'navigation',
  'global',
];

const BY_ID = new Map(HOTKEY_ACTIONS.map((action) => [action.id, action]));

export function hotkeyAction(id: string): HotkeyAction | undefined {
  return BY_ID.get(id);
}

/** The i18n key of an action's label (dots would read as nesting): `go.today` → `go_today`. */
export function hotkeyLabelKey(id: string): string {
  return id.replaceAll('.', '_');
}

/** Splits `g t` into chords; `mod+k` is one chord. */
export function splitSequence(combo: string): string[] {
  return combo
    .trim()
    .split(/\s+/)
    .filter((chord) => chord.length > 0);
}

/** Parses a combo or sequence; throws on an invalid one. */
export function parseSequence(combo: string, platform: Platform = 'windows'): KeyCombo[] {
  const chords = splitSequence(combo);
  if (chords.length === 0) throw new Error('Empty hotkey');
  if (chords.length > 3) throw new Error('A sequence has at most three keys');
  return chords.map((chord) => parseCombo(chord, platform));
}

export function isValidCombo(combo: string): boolean {
  try {
    parseSequence(combo);
    return true;
  } catch {
    return false;
  }
}

/** The combo each action uses now (`''` = unbound), defaults overridden by the user's changes. */
export function effectiveBindings(
  overrides: Readonly<Record<string, string>>,
): Map<string, string> {
  const result = new Map<string, string>();
  for (const action of HOTKEY_ACTIONS) {
    const custom = overrides[action.id];
    const combo =
      custom !== undefined && (custom === '' || isValidCombo(custom))
        ? custom
        : action.defaultCombo;
    result.set(action.id, combo);
  }
  return result;
}

/** A canonical text for comparisons: `ctrl+shift+k`, chords joined with a space. */
export function normalizeCombo(combo: string, platform: Platform = 'windows'): string {
  return parseSequence(combo, platform)
    .map((chord) =>
      [
        chord.ctrl && 'ctrl',
        chord.alt && 'alt',
        chord.shift && 'shift',
        chord.meta && 'meta',
        chord.key,
      ]
        .filter(Boolean)
        .join('+'),
    )
    .join(' ');
}

export interface HotkeyConflict {
  combo: string;
  ids: string[];
}

/**
 * Pairs of actions that cannot both work: the same combo, or a single key that is also the first
 * key of a sequence (`g` would always win over `g t`).
 */
export function findConflicts(bindings: ReadonlyMap<string, string>): HotkeyConflict[] {
  const normalized: { id: string; combo: string }[] = [];
  for (const [id, combo] of bindings) {
    if (!combo) continue;
    try {
      normalized.push({ id, combo: normalizeCombo(combo) });
    } catch {
      // An invalid combo is reported elsewhere; it cannot conflict.
    }
  }
  const conflicts = new Map<string, Set<string>>();
  const add = (combo: string, a: string, b: string): void => {
    const set = conflicts.get(combo) ?? new Set<string>();
    set.add(a);
    set.add(b);
    conflicts.set(combo, set);
  };
  for (let i = 0; i < normalized.length; i += 1) {
    for (let j = i + 1; j < normalized.length; j += 1) {
      const a = normalized[i];
      const b = normalized[j];
      if (!a || !b) continue;
      if (a.combo === b.combo) add(a.combo, a.id, b.id);
      else if (b.combo.startsWith(`${a.combo} `)) add(a.combo, a.id, b.id);
      else if (a.combo.startsWith(`${b.combo} `)) add(b.combo, a.id, b.id);
    }
  }
  return [...conflicts.entries()].map(([combo, ids]) => ({ combo, ids: [...ids].sort() }));
}

/** The ids that take part in any conflict (for a warning next to each row). */
export function conflictingIds(bindings: ReadonlyMap<string, string>): Set<string> {
  return new Set(findConflicts(bindings).flatMap((c) => c.ids));
}

const KEY_LABELS: Record<string, string> = {
  ' ': 'Space',
  escape: 'Esc',
  enter: 'Enter',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  delete: 'Del',
  backspace: 'Backspace',
  tab: 'Tab',
};

/** Keys of one chord for display: `['Ctrl', 'Shift', 'K']`; `shift+/` is shown as `?`. */
export function chordLabels(chord: string, platform: Platform = 'windows'): string[] {
  const parsed = parseCombo(chord, platform);
  if (parsed.shift && parsed.key === '/' && !parsed.ctrl && !parsed.alt && !parsed.meta)
    return ['?'];
  const keys: string[] = [];
  if (parsed.ctrl) keys.push('Ctrl');
  if (parsed.alt) keys.push(platform === 'mac' ? '⌥' : 'Alt');
  if (parsed.shift) keys.push('Shift');
  if (parsed.meta) keys.push(platform === 'mac' ? '⌘' : 'Win');
  keys.push(KEY_LABELS[parsed.key] ?? parsed.key.toUpperCase());
  return keys;
}

const ACCELERATOR_KEYS: Record<string, string> = {
  ' ': 'Space',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  ';': 'Semicolon',
  "'": 'Quote',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
  '-': 'Minus',
  '=': 'Equal',
  '`': 'Backquote',
  escape: 'Escape',
  enter: 'Enter',
  tab: 'Tab',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  delete: 'Delete',
  backspace: 'Backspace',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  insert: 'Insert',
};

/**
 * The Tauri accelerator of a global shortcut (`Ctrl+Shift+Space`). Global shortcuts are one chord
 * with at least one of Ctrl / Alt / Win (a bare key would swallow typing in every program);
 * `null` when the combo cannot be global.
 */
export function toAccelerator(combo: string): string | null {
  let chords: KeyCombo[];
  try {
    chords = parseSequence(combo);
  } catch {
    return null;
  }
  const [chord] = chords;
  if (!chord || chords.length !== 1) return null;
  if (!chord.ctrl && !chord.alt && !chord.meta) return null;
  const parts: string[] = [];
  if (chord.ctrl) parts.push('Ctrl');
  if (chord.alt) parts.push('Alt');
  if (chord.shift) parts.push('Shift');
  if (chord.meta) parts.push('Super');
  const key = chord.key;
  let name = ACCELERATOR_KEYS[key];
  if (!name) {
    if (/^[a-z]$/.test(key)) name = key.toUpperCase();
    else if (/^[0-9]$/.test(key)) name = key;
    else if (/^f([1-9]|1[0-9]|2[0-4])$/.test(key)) name = key.toUpperCase();
    else return null;
  }
  parts.push(name);
  return parts.join('+');
}

export interface KeyEventInfo {
  key: string;
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

const CODE_KEYS: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Space: 'space',
};

/**
 * The chord a key press stands for, in combo syntax (`ctrl+shift+k`), when recording a new
 * shortcut. Physical keys for letters, digits and punctuation, so the Russian layout records
 * `ctrl+k`, not `ctrl+л`. `null` for a lone modifier.
 */
export function chordFromEvent(event: KeyEventInfo): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'OS'].includes(event.key)) return null;
  let key: string;
  if (/^Key[A-Z]$/.test(event.code)) key = event.code.slice(3).toLowerCase();
  else if (/^Digit[0-9]$/.test(event.code)) key = event.code.slice(5);
  else if (/^Numpad[0-9]$/.test(event.code)) key = event.code.slice(6);
  else if (CODE_KEYS[event.code]) key = CODE_KEYS[event.code] ?? '';
  else if (event.key === ' ') key = 'space';
  else key = event.key.toLowerCase();
  if (!key) return null;
  const parts: string[] = [];
  if (event.ctrlKey) parts.push('ctrl');
  if (event.altKey) parts.push('alt');
  if (event.shiftKey) parts.push('shift');
  if (event.metaKey) parts.push('meta');
  // `+` cannot appear inside a combo; it is written as `plus`.
  parts.push(key === '+' ? 'plus' : key);
  return parts.join('+');
}
