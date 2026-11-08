/**
 * Manual ordering with fractional `sort_order` values (docs/02-data-model.md `tasks.sort_order`).
 *
 * Moving an item only rewrites that item (the midpoint of its new neighbours). When the gap
 * between neighbours gets too small for a REAL to split reliably, the list is renumbered.
 */

export interface OrderedItem {
  id: string;
  sortOrder: number;
}

export interface OrderUpdate {
  id: string;
  sortOrder: number;
}

/** Below this gap a midpoint is no longer trustworthy. */
export const MIN_ORDER_GAP = 1e-6;

/** Spacing used when appending and renumbering. */
export const ORDER_STEP = 1;

/** The `sort_order` for an item appended after everything else. */
export function orderAfter(maxExisting: number | null | undefined): number {
  return (maxExisting ?? 0) + ORDER_STEP;
}

/**
 * Computes the updates needed to move `movedId` to `targetIndex` of the *resulting* list.
 * `items` must be in their current display order. Returns `[]` when nothing changes.
 */
export function computeReorder(
  items: readonly OrderedItem[],
  movedId: string,
  targetIndex: number,
): OrderUpdate[] {
  const from = items.findIndex((item) => item.id === movedId);
  const moved = items[from];
  if (!moved) return [];

  const rest = items.filter((item) => item.id !== movedId);
  const index = Math.min(Math.max(0, Math.trunc(targetIndex)), rest.length);
  if (index === from) return [];

  const prev = rest[index - 1];
  const next = rest[index];

  let sortOrder: number;
  if (prev && next) sortOrder = (prev.sortOrder + next.sortOrder) / 2;
  else if (prev) sortOrder = prev.sortOrder + ORDER_STEP;
  else if (next) sortOrder = next.sortOrder - ORDER_STEP;
  else sortOrder = ORDER_STEP;

  const crowded =
    (prev !== undefined && sortOrder - prev.sortOrder < MIN_ORDER_GAP) ||
    (next !== undefined && next.sortOrder - sortOrder < MIN_ORDER_GAP);
  if (!crowded) return [{ id: movedId, sortOrder }];

  // Renumber the whole list in its new order, writing only rows whose value changes.
  const reordered = [...rest.slice(0, index), moved, ...rest.slice(index)];
  const updates: OrderUpdate[] = [];
  reordered.forEach((item, position) => {
    const value = (position + 1) * ORDER_STEP;
    if (item.id === movedId || item.sortOrder !== value)
      updates.push({ id: item.id, sortOrder: value });
  });
  return updates;
}
