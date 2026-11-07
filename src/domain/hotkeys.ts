/**
 * Pure hotkey matching (docs/features/notifications-tray-hotkeys.md "In-app hotkeys").
 *
 * Letters and digits are matched by physical key (`event.code`), so Ctrl+K works with a
 * Russian keyboard layout, where `event.key` would be "л".
 */

export interface KeyCombo {
  /** Lower-case key name, e.g. `k`, `,`, `space`, `escape`, `f5`. */
  key: string;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
}

export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

export type Platform = 'windows' | 'mac';

const KEY_ALIASES: Record<string, string> = {
  esc: 'escape',
  space: ' ',
  spacebar: ' ',
  plus: '+',
  return: 'enter',
  del: 'delete',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
};

/** Physical-key codes for punctuation that `event.key` reports differently per layout. */
const PUNCTUATION_CODES: Record<string, string> = {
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
};

/**
 * Parses `mod+shift+k`. `mod` is Ctrl on Windows and Cmd on macOS.
 * Throws on an empty combo or one without a key.
 */
export function parseCombo(combo: string, platform: Platform = 'windows'): KeyCombo {
  const parts = combo
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
  // A literal "+" key is written as `plus` ("mod+plus"); a trailing "+" splits to nothing.
  const result: KeyCombo = { key: '', ctrl: false, shift: false, alt: false, meta: false };
  for (const part of parts) {
    if (part === 'mod') {
      if (platform === 'mac') result.meta = true;
      else result.ctrl = true;
    } else if (part === 'ctrl' || part === 'control') result.ctrl = true;
    else if (part === 'shift') result.shift = true;
    else if (part === 'alt' || part === 'option') result.alt = true;
    else if (part === 'meta' || part === 'cmd' || part === 'win') result.meta = true;
    else {
      if (result.key) throw new Error(`Hotkey "${combo}" has more than one key`);
      result.key = KEY_ALIASES[part] ?? part;
    }
  }
  if (!result.key) throw new Error(`Hotkey "${combo}" has no key`);
  return result;
}

/** `true` when the event is exactly this combo (no extra modifiers). */
export function matchesCombo(combo: KeyCombo, event: KeyEventLike): boolean {
  if (
    combo.ctrl !== event.ctrlKey ||
    combo.shift !== event.shiftKey ||
    combo.alt !== event.altKey ||
    combo.meta !== event.metaKey
  ) {
    return false;
  }
  const { key } = combo;
  if (/^[a-z]$/.test(key)) return event.code === `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return event.code === `Digit${key}` || event.code === `Numpad${key}`;
  const punctuation = PUNCTUATION_CODES[key];
  if (punctuation) return event.code === punctuation;
  return event.key.toLowerCase() === key;
}

/** Combos with Ctrl/Alt/Cmd keep working while the user is typing in a field. */
export function hasCommandModifier(combo: KeyCombo): boolean {
  return combo.ctrl || combo.alt || combo.meta;
}

/** Whether keyboard input at `target` is text entry (so bare-key shortcuts must not fire). */
export function isTypingTarget(
  target: { tagName?: string; isContentEditable?: boolean; type?: string } | null,
): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName?.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (target.type ?? 'text').toLowerCase();
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(
      type,
    );
  }
  return false;
}
