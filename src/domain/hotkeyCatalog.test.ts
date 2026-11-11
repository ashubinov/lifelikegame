import { describe, expect, it } from 'vitest';
import ru from '@/i18n/locales/ru/settings.json';
import en from '@/i18n/locales/en/settings.json';
import {
  HOTKEY_ACTIONS,
  hotkeyLabelKey,
  chordFromEvent,
  chordLabels,
  conflictingIds,
  effectiveBindings,
  findConflicts,
  normalizeCombo,
  parseSequence,
  toAccelerator,
} from './hotkeyCatalog';

const ev = (over: Partial<Parameters<typeof chordFromEvent>[0]>) => ({
  key: '',
  code: '',
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...over,
});

describe('hotkey catalog', () => {
  it('has unique ids, valid defaults and no conflicts out of the box', () => {
    const ids = HOTKEY_ACTIONS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const action of HOTKEY_ACTIONS) {
      if (action.defaultCombo) expect(() => parseSequence(action.defaultCombo)).not.toThrow();
    }
    expect(findConflicts(effectiveBindings({}))).toEqual([]);
  });

  it('every action has a label in both languages', () => {
    for (const action of HOTKEY_ACTIONS) {
      const key = hotkeyLabelKey(action.id) as keyof typeof ru.hotkeys.actions;
      expect(ru.hotkeys.actions[key], action.id).toBeTruthy();
      expect(en.hotkeys.actions[key], action.id).toBeTruthy();
    }
  });

  it('applies overrides; an empty override unbinds, an invalid one is ignored', () => {
    const b = effectiveBindings({ 'palette.toggle': 'mod+p', 'task.new': '', undo: 'mod+' });
    expect(b.get('palette.toggle')).toBe('mod+p');
    expect(b.get('task.new')).toBe('');
    expect(b.get('undo')).toBe('mod+z');
  });

  it('detects equal combos and a key that shadows a sequence', () => {
    const same = effectiveBindings({ 'palette.toggle': 'mod+j' });
    expect(findConflicts(same)).toEqual([
      { combo: 'ctrl+j', ids: ['palette.toggle', 'right-panel.toggle'] },
    ]);
    const shadow = effectiveBindings({ 'task.new': 'g' });
    expect(conflictingIds(shadow).has('task.new')).toBe(true);
    expect(conflictingIds(shadow).has('go.today')).toBe(true);
    // mod and ctrl are the same key on Windows.
    expect(normalizeCombo('mod+shift+k')).toBe(normalizeCombo('ctrl+shift+k'));
  });

  it('formats keys for display', () => {
    expect(chordLabels('mod+shift+space')).toEqual(['Ctrl', 'Shift', 'Space']);
    expect(chordLabels('shift+/')).toEqual(['?']);
    expect(chordLabels('g')).toEqual(['G']);
  });

  it('builds Tauri accelerators for global shortcuts only when they have a modifier', () => {
    expect(toAccelerator('mod+shift+space')).toBe('Ctrl+Shift+Space');
    expect(toAccelerator('mod+shift+l')).toBe('Ctrl+Shift+L');
    expect(toAccelerator('alt+f2')).toBe('Alt+F2');
    expect(toAccelerator('ctrl+,')).toBe('Ctrl+Comma');
    expect(toAccelerator('shift+a')).toBeNull();
    expect(toAccelerator('g t')).toBeNull();
    expect(toAccelerator('')).toBeNull();
  });

  it('records chords by physical key (Russian layout)', () => {
    expect(chordFromEvent(ev({ key: 'л', code: 'KeyK', ctrlKey: true }))).toBe('ctrl+k');
    expect(chordFromEvent(ev({ key: 'Control', code: 'ControlLeft', ctrlKey: true }))).toBeNull();
    expect(chordFromEvent(ev({ key: ' ', code: 'Space', ctrlKey: true, shiftKey: true }))).toBe(
      'ctrl+shift+space',
    );
    expect(chordFromEvent(ev({ key: 'б', code: 'Comma', ctrlKey: true }))).toBe('ctrl+,');
    expect(chordFromEvent(ev({ key: 'F5', code: 'F5' }))).toBe('f5');
  });
});
