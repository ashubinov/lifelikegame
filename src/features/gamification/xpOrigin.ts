/**
 * Where on screen an XP gain should visually start. A task row records its checkbox position
 * right before completing the task; the XP effects layer reads it when `xp.gained` arrives.
 * Pure UI plumbing — nothing here touches data.
 */
export interface Point {
  x: number;
  y: number;
}

const origins = new Map<string, Point>();
const MAX_ENTRIES = 20;

export function rememberXpOrigin(taskId: string, element: Element | null): void {
  if (!element) return;
  const rect = element.getBoundingClientRect();
  origins.set(taskId, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  while (origins.size > MAX_ENTRIES) {
    const oldest = origins.keys().next().value;
    if (oldest === undefined) break;
    origins.delete(oldest);
  }
}

/** Returns (and forgets) the recorded point, if any. */
export function takeXpOrigin(taskId: string | null): Point | undefined {
  if (taskId === null) return undefined;
  const point = origins.get(taskId);
  origins.delete(taskId);
  return point;
}
