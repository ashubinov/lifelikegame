import { describe, expect, it } from 'vitest';
import { NAV_ITEM_IDS } from '@/domain/nav';
import { NAV_ICONS, NAV_PATHS, navIdForPath } from './navItems';

describe('navigation metadata', () => {
  it('has a unique path and an icon for every screen', () => {
    expect(Object.keys(NAV_PATHS).sort()).toEqual([...NAV_ITEM_IDS].sort());
    expect(Object.keys(NAV_ICONS).sort()).toEqual([...NAV_ITEM_IDS].sort());
    expect(new Set(Object.values(NAV_PATHS)).size).toBe(NAV_ITEM_IDS.length);
  });

  it('maps pathnames back to nav ids', () => {
    expect(navIdForPath('/')).toBe('dashboard');
    expect(navIdForPath('/today')).toBe('today');
    expect(navIdForPath('/goals/some-id')).toBe('goals');
    expect(navIdForPath('/settings')).toBe('settings');
    expect(navIdForPath('/nope')).toBeUndefined();
  });
});
