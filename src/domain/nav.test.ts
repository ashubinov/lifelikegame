import { describe, expect, it } from 'vitest';
import { defaultSidebarItems, NAV_ITEM_IDS, resolveSidebarItems, type SidebarItem } from './nav';

describe('sidebar items', () => {
  it('defaults to every screen, visible, in the documented order', () => {
    const items = defaultSidebarItems();
    expect(items.map((i) => i.id)).toEqual([...NAV_ITEM_IDS]);
    expect(items.every((i) => i.visible)).toBe(true);
    expect(items[0]?.id).toBe('dashboard');
    expect(items[1]?.id).toBe('today');
  });

  it('keeps a saved order and visibility', () => {
    const saved: SidebarItem[] = [
      { id: 'today', visible: true },
      { id: 'notes', visible: false },
      { id: 'dashboard', visible: true },
    ];
    const resolved = resolveSidebarItems(saved);
    expect(resolved.slice(0, 3)).toEqual(saved);
    expect(resolved).toHaveLength(NAV_ITEM_IDS.length);
  });

  it('appends screens that the saved layout does not know yet', () => {
    const resolved = resolveSidebarItems([{ id: 'goals', visible: false }]);
    expect(resolved[0]).toEqual({ id: 'goals', visible: false });
    expect(resolved.slice(1).map((i) => i.id)).toEqual(NAV_ITEM_IDS.filter((id) => id !== 'goals'));
    expect(resolved.slice(1).every((i) => i.visible)).toBe(true);
  });

  it('drops duplicates, keeping the first occurrence', () => {
    const resolved = resolveSidebarItems([
      { id: 'goals', visible: false },
      { id: 'goals', visible: true },
    ]);
    expect(resolved.filter((i) => i.id === 'goals')).toEqual([{ id: 'goals', visible: false }]);
  });

  it('resolves an empty layout to the default one', () => {
    expect(resolveSidebarItems([])).toEqual(defaultSidebarItems());
  });
});
