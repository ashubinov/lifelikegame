import { describe, expect, it } from 'vitest';
import { computeReorder, orderAfter, type OrderedItem } from './ordering';

const list = (...orders: number[]): OrderedItem[] =>
  orders.map((sortOrder, index) => ({ id: String.fromCharCode(97 + index), sortOrder }));

/** Applies updates and returns the resulting id order. */
function apply(items: OrderedItem[], updates: { id: string; sortOrder: number }[]): string[] {
  const map = new Map(items.map((item) => [item.id, item.sortOrder]));
  for (const update of updates) map.set(update.id, update.sortOrder);
  return [...map.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

describe('computeReorder', () => {
  it('puts an item between two neighbours at the midpoint', () => {
    const items = list(1, 2, 3, 4);
    const updates = computeReorder(items, 'd', 1); // d goes between a and b
    expect(updates).toEqual([{ id: 'd', sortOrder: 1.5 }]);
    expect(apply(items, updates)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('moves to the very top', () => {
    const items = list(1, 2, 3);
    const updates = computeReorder(items, 'c', 0);
    expect(apply(items, updates)).toEqual(['c', 'a', 'b']);
    expect(updates).toHaveLength(1);
  });

  it('moves to the very bottom', () => {
    const items = list(1, 2, 3);
    const updates = computeReorder(items, 'a', 2);
    expect(apply(items, updates)).toEqual(['b', 'c', 'a']);
  });

  it('does nothing when the position is unchanged', () => {
    expect(computeReorder(list(1, 2, 3), 'b', 1)).toEqual([]);
  });

  it('ignores unknown ids and clamps out-of-range targets', () => {
    expect(computeReorder(list(1, 2), 'zzz', 0)).toEqual([]);
    const items = list(1, 2, 3);
    expect(apply(items, computeReorder(items, 'a', 99))).toEqual(['b', 'c', 'a']);
    expect(apply(items, computeReorder(items, 'c', -5))).toEqual(['c', 'a', 'b']);
  });

  it('renumbers the list when neighbours are too close together', () => {
    const items = list(1, 1 + 1e-9, 5);
    const updates = computeReorder(items, 'c', 1);
    expect(apply(items, updates)).toEqual(['a', 'c', 'b']);
    // The whole list was renumbered with clean spacing.
    expect(updates.every((u) => Number.isInteger(u.sortOrder))).toBe(true);
  });

  it('survives many repeated insertions at the same spot', () => {
    let items = list(1, 2, 3);
    for (let round = 0; round < 80; round += 1) {
      const last = items[items.length - 1];
      if (!last) throw new Error('unreachable');
      const updates = computeReorder(items, last.id, 1);
      const byId = new Map(items.map((item) => [item.id, item]));
      for (const update of updates) {
        const existing = byId.get(update.id);
        if (existing) existing.sortOrder = update.sortOrder;
      }
      items = [...byId.values()].sort((a, b) => a.sortOrder - b.sortOrder);
      // Orders must stay distinct, otherwise the display order would be ambiguous.
      expect(new Set(items.map((item) => item.sortOrder)).size).toBe(items.length);
    }
  });

  it('treats equal sort orders as crowded and renumbers', () => {
    const items = list(0, 0, 0);
    const updates = computeReorder(items, 'c', 0);
    expect(apply(items, updates)).toEqual(['c', 'a', 'b']);
  });
});

describe('orderAfter', () => {
  it('appends after the current maximum', () => {
    expect(orderAfter(null)).toBe(1);
    expect(orderAfter(undefined)).toBe(1);
    expect(orderAfter(41)).toBe(42);
  });
});
