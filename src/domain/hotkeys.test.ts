import { describe, expect, it } from 'vitest';
import {
  hasCommandModifier,
  isTypingTarget,
  matchesCombo,
  parseCombo,
  type KeyEventLike,
} from './hotkeys';

const event = (over: Partial<KeyEventLike>): KeyEventLike => ({
  key: '',
  code: '',
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...over,
});

describe('parseCombo', () => {
  it('maps mod to Ctrl on Windows and Cmd on macOS', () => {
    expect(parseCombo('mod+k')).toEqual({
      key: 'k',
      ctrl: true,
      shift: false,
      alt: false,
      meta: false,
    });
    expect(parseCombo('mod+k', 'mac')).toEqual({
      key: 'k',
      ctrl: false,
      shift: false,
      alt: false,
      meta: true,
    });
  });

  it('parses modifiers in any order and case', () => {
    expect(parseCombo('Shift+CTRL+Space')).toEqual({
      key: ' ',
      ctrl: true,
      shift: true,
      alt: false,
      meta: false,
    });
    expect(parseCombo('alt+esc').key).toBe('escape');
  });

  it('rejects empty combos and combos with two keys', () => {
    expect(() => parseCombo('')).toThrow(/no key/);
    expect(() => parseCombo('ctrl+')).toThrow(/no key/);
    expect(() => parseCombo('a+b')).toThrow(/more than one key/);
  });
});

describe('matchesCombo', () => {
  it('matches Ctrl+K by physical key, including on a Russian layout', () => {
    const combo = parseCombo('mod+k');
    expect(matchesCombo(combo, event({ key: 'k', code: 'KeyK', ctrlKey: true }))).toBe(true);
    expect(matchesCombo(combo, event({ key: 'л', code: 'KeyK', ctrlKey: true }))).toBe(true);
    expect(matchesCombo(combo, event({ key: 'K', code: 'KeyK', ctrlKey: true }))).toBe(true);
  });

  it('requires the exact modifier set', () => {
    const combo = parseCombo('mod+k');
    expect(matchesCombo(combo, event({ key: 'k', code: 'KeyK' }))).toBe(false);
    expect(
      matchesCombo(combo, event({ key: 'k', code: 'KeyK', ctrlKey: true, shiftKey: true })),
    ).toBe(false);
    expect(
      matchesCombo(combo, event({ key: 'k', code: 'KeyK', ctrlKey: true, altKey: true })),
    ).toBe(false);
    expect(matchesCombo(combo, event({ key: 'k', code: 'KeyK', metaKey: true }))).toBe(false);
  });

  it('matches punctuation by physical key (Ctrl+, opens settings on any layout)', () => {
    const combo = parseCombo('mod+,');
    expect(matchesCombo(combo, event({ key: ',', code: 'Comma', ctrlKey: true }))).toBe(true);
    expect(matchesCombo(combo, event({ key: 'б', code: 'Comma', ctrlKey: true }))).toBe(true);
    expect(matchesCombo(combo, event({ key: '.', code: 'Period', ctrlKey: true }))).toBe(false);
  });

  it('matches digits, named keys and function keys', () => {
    expect(matchesCombo(parseCombo('1'), event({ key: '1', code: 'Digit1' }))).toBe(true);
    expect(matchesCombo(parseCombo('1'), event({ key: '1', code: 'Numpad1' }))).toBe(true);
    expect(matchesCombo(parseCombo('escape'), event({ key: 'Escape', code: 'Escape' }))).toBe(true);
    expect(
      matchesCombo(
        parseCombo('ctrl+shift+space'),
        event({ key: ' ', code: 'Space', ctrlKey: true, shiftKey: true }),
      ),
    ).toBe(true);
    expect(matchesCombo(parseCombo('f5'), event({ key: 'F5', code: 'F5' }))).toBe(true);
  });
});

describe('typing-target scope', () => {
  it('treats text fields and editable regions as typing targets', () => {
    expect(isTypingTarget({ tagName: 'INPUT', type: 'text' })).toBe(true);
    expect(isTypingTarget({ tagName: 'input' })).toBe(true);
    expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  });

  it('does not treat buttons, checkboxes or plain elements as typing targets', () => {
    expect(isTypingTarget({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(isTypingTarget({ tagName: 'DIV' })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });

  it('lets combos with Ctrl/Alt/Cmd work while typing, but not bare keys or Shift', () => {
    expect(hasCommandModifier(parseCombo('mod+k'))).toBe(true);
    expect(hasCommandModifier(parseCombo('alt+n'))).toBe(true);
    expect(hasCommandModifier(parseCombo('n'))).toBe(false);
    expect(hasCommandModifier(parseCombo('shift+n'))).toBe(false);
  });
});
