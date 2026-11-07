/**
 * Sidebar navigation model (docs/00-vision.md "Main screens", docs/03-design-system.md §5).
 * The order and visibility of items is a user setting (`layout.sidebar_items`).
 */
import { z } from 'zod';

/** All main screens, in the default sidebar order. */
export const NAV_ITEM_IDS = [
  'dashboard',
  'today',
  'goals',
  'habits',
  'calendar',
  'skills',
  'achievements',
  'notes',
  'graph',
  'stats',
  'journal',
  'ai',
  'profile',
  'settings',
] as const;

export type NavItemId = (typeof NAV_ITEM_IDS)[number];

export const sidebarItemSchema = z.object({
  id: z.enum(NAV_ITEM_IDS),
  visible: z.boolean(),
});

export type SidebarItem = z.infer<typeof sidebarItemSchema>;

export function defaultSidebarItems(): SidebarItem[] {
  return NAV_ITEM_IDS.map((id) => ({ id, visible: true }));
}

/**
 * Reconciles a saved sidebar layout with the current set of screens:
 * unknown ids and duplicates are dropped, screens added by newer versions are
 * appended (visible), and the saved order/visibility of the rest is kept.
 */
export function resolveSidebarItems(saved: readonly SidebarItem[]): SidebarItem[] {
  const seen = new Set<NavItemId>();
  const result: SidebarItem[] = [];
  for (const item of saved) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push({ id: item.id, visible: item.visible });
  }
  for (const id of NAV_ITEM_IDS) {
    if (!seen.has(id)) result.push({ id, visible: true });
  }
  return result;
}
