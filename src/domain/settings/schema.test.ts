import { describe, expect, it } from 'vitest';
import {
  assertSettingValue,
  defaultSetting,
  defaultSettings,
  isSettingKey,
  parseSettings,
  SETTING_KEYS,
  settingsSchema,
} from './schema';

describe('settings defaults', () => {
  it('matches the documented defaults', () => {
    const s = defaultSettings();
    expect(s['general.language']).toBe('ru');
    expect(s['general.day_start_hour']).toBe(4);
    expect(s['general.week_start']).toBe('monday');
    expect(s['general.minimize_to_tray']).toBe(true);
    expect(s['appearance.theme_id']).toBe('graphite');
    expect(s['appearance.mode']).toBe('dark');
    expect(s['appearance.font_size']).toBe(14);
    expect(s['appearance.motion']).toBe('system');
    expect(s['layout.right_panel_width']).toBe(360);
    expect(s['tasks.daily_capacity_minutes']).toBe(360);
    expect(s['gamification.penalty_mode']).toBe('soft');
    expect(s['gamification.allow_delevel']).toBe(false);
    expect(s['xp.difficulty_base']).toEqual({
      trivial: 5,
      easy: 10,
      medium: 20,
      hard: 40,
      epic: 80,
    });
    expect(s['xp.level_curve']).toEqual({ base: 100, exponent: 1.35 });
    expect(s['xp.skill_curve']).toEqual({ base: 50, growth: 1.3 });
    expect(s['reviews.daily_time']).toBe('21:30');
    expect(s['ai.share_notes_content']).toBe(false);
    expect(s['backup.keep']).toBe(14);
    expect(s['trash.auto_purge_days']).toBe(30);
  });

  it('is valid against every key schema', () => {
    for (const key of SETTING_KEYS) {
      expect(() => assertSettingValue(key, defaultSetting(key))).not.toThrow();
    }
  });

  it('returns independent copies (mutating one never leaks into the defaults)', () => {
    const a = defaultSetting('xp.difficulty_base');
    a.trivial = 999;
    expect(defaultSetting('xp.difficulty_base').trivial).toBe(5);

    const items = defaultSetting('layout.sidebar_items');
    items.length = 0;
    expect(defaultSetting('layout.sidebar_items').length).toBeGreaterThan(0);
  });

  it('uses unique, dotted keys', () => {
    expect(new Set(SETTING_KEYS).size).toBe(SETTING_KEYS.length);
    for (const key of SETTING_KEYS) expect(key).toMatch(/^[a-z_]+\.[a-z0-9_]+$/);
  });
});

describe('parseSettings', () => {
  it('returns all defaults for an empty store', () => {
    const { settings, invalidKeys } = parseSettings({});
    expect(settings).toEqual(defaultSettings());
    expect(invalidKeys).toEqual([]);
  });

  it('applies stored values over defaults', () => {
    const { settings } = parseSettings({
      'general.language': 'en',
      'appearance.theme_id': 'paper',
      'appearance.accent_override': '#ff8800',
      'xp.level_curve': { base: 120, exponent: 1.4 },
    });
    expect(settings['general.language']).toBe('en');
    expect(settings['appearance.theme_id']).toBe('paper');
    expect(settings['appearance.accent_override']).toBe('#ff8800');
    expect(settings['xp.level_curve']).toEqual({ base: 120, exponent: 1.4 });
    expect(settings['general.day_start_hour']).toBe(4); // untouched
  });

  it('ignores unknown keys', () => {
    const { settings, invalidKeys } = parseSettings({ 'nope.not_a_setting': 1 });
    expect(settings).toEqual(defaultSettings());
    expect(invalidKeys).toEqual([]);
    expect('nope.not_a_setting' in settings).toBe(false);
  });

  it('falls back to the default for invalid values and reports them', () => {
    const { settings, invalidKeys } = parseSettings({
      'general.language': 'de',
      'general.day_start_hour': 99,
      'appearance.accent_override': 'red',
      'general.minimize_to_tray': false, // valid, must survive
    });
    expect(settings['general.language']).toBe('ru');
    expect(settings['general.day_start_hour']).toBe(4);
    expect(settings['appearance.accent_override']).toBeNull();
    expect(settings['general.minimize_to_tray']).toBe(false);
    expect(invalidKeys.sort()).toEqual(
      ['appearance.accent_override', 'general.day_start_hour', 'general.language'].sort(),
    );
  });

  it('validates nested structures', () => {
    const { settings, invalidKeys } = parseSettings({
      'xp.difficulty_base': { trivial: 5, easy: 10 }, // incomplete
      'appearance.background': { type: 'gradient', stops: [], angle: 0, animated: false },
      'layout.sidebar_items': [{ id: 'bogus', visible: true }],
    });
    expect(settings['xp.difficulty_base']).toEqual(defaultSetting('xp.difficulty_base'));
    expect(settings['appearance.background']).toEqual({ type: 'solid' });
    expect(settings['layout.sidebar_items']).toEqual(defaultSetting('layout.sidebar_items'));
    expect(invalidKeys).toHaveLength(3);
  });

  it('accepts every background variant', () => {
    const base = { path: 'a.webp', blur: 10, dim: 30, position: 'center', fit: 'cover' } as const;
    const variants = [
      { type: 'solid' },
      {
        type: 'gradient',
        stops: [
          { color: '#000000', position: 0 },
          { color: '#ffffff', position: 1 },
        ],
        angle: 45,
        animated: true,
      },
      { type: 'mesh', colors: ['#112233', '#445566'], speed: 0.4 },
      { type: 'particles', density: 0.5, speed: 0.2 },
      { type: 'image', ...base },
      { type: 'video', ...base, pauseWhenUnfocused: true },
    ];
    for (const background of variants) {
      const { invalidKeys } = parseSettings({ 'appearance.background': background });
      expect(invalidKeys).toEqual([]);
    }
  });
});

describe('settingsSchema (whole object)', () => {
  it('fills a partial object with defaults and strips unknown keys', () => {
    const parsed = settingsSchema.parse({ 'general.language': 'en', junk: true });
    expect(parsed['general.language']).toBe('en');
    expect(parsed['general.week_start']).toBe('monday');
    expect('junk' in parsed).toBe(false);
  });

  it('never throws on garbage input values', () => {
    const parsed = settingsSchema.parse({ 'general.language': 123, 'tasks.rollover': null });
    expect(parsed['general.language']).toBe('ru');
    expect(parsed['tasks.rollover']).toBe('move_to_today');
  });
});

describe('assertSettingValue / isSettingKey', () => {
  it('returns the parsed value when valid', () => {
    expect(assertSettingValue('general.week_start', 'sunday')).toBe('sunday');
  });

  it('throws a readable error naming the key when invalid', () => {
    expect(() => assertSettingValue('general.day_start_hour', 30)).toThrow(
      /general\.day_start_hour/,
    );
    expect(() => assertSettingValue('appearance.mode', 'sepia')).toThrow(TypeError);
  });

  it('recognises known keys only', () => {
    expect(isSettingKey('general.language')).toBe(true);
    expect(isSettingKey('toString')).toBe(false);
    expect(isSettingKey('nope')).toBe(false);
  });
});

describe('calendar column width', () => {
  it('is 0 (fit the window) or between 90 and 800 px', () => {
    expect(assertSettingValue('calendar.column_width', 0)).toBe(0);
    expect(assertSettingValue('calendar.column_width', 240)).toBe(240);
    expect(() => assertSettingValue('calendar.column_width', 50)).toThrow();
    expect(() => assertSettingValue('calendar.column_width', 900)).toThrow();
    expect(defaultSetting('calendar.column_width')).toBe(0);
  });
});
