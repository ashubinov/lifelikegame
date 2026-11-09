/**
 * "Time by goal / area / skill": where the minutes went. A finished task stands for its tracked
 * focus minutes, or its estimate when it has none (the repository decides that per row).
 */
import type { SharesView, TimeRow } from './types';

export const SHARE_DIMENSIONS = ['goal', 'area', 'skill'] as const;
export type ShareDimension = (typeof SHARE_DIMENSIONS)[number];

/** Entries beyond this many are merged into one "other" slice. */
export const MAX_SHARE_ITEMS = 8;

/** Id of the merged tail of small entries. */
export const OTHER_SHARE_ID = '__other__';

export interface ShareLabels {
  /** Name of the merged tail. */
  other: string;
  /** Name of the entry for time that belongs to no goal / area / skill. */
  none: string;
}

export function buildShares(
  rows: readonly TimeRow[],
  dimension: ShareDimension,
  nameOf: (id: string) => string,
  labels: ShareLabels,
  maxItems = MAX_SHARE_ITEMS,
): SharesView {
  const totals = new Map<string | null, number>();
  const add = (id: string | null, minutes: number): void => {
    totals.set(id, (totals.get(id) ?? 0) + minutes);
  };
  for (const row of rows) {
    if (row.minutes <= 0) continue;
    if (dimension === 'goal') add(row.goalId, row.minutes);
    else if (dimension === 'area') add(row.areaId, row.minutes);
    else {
      const weight = row.skills.reduce((sum, skill) => sum + skill.weight, 0);
      if (weight <= 0) add(null, row.minutes);
      else for (const skill of row.skills) add(skill.id, (row.minutes * skill.weight) / weight);
    }
  }
  const sorted = [...totals.entries()]
    .map(([id, minutes]) => ({ id, name: id === null ? labels.none : nameOf(id), minutes }))
    .sort((a, b) => b.minutes - a.minutes);
  // "No goal / area / skill" is always listed last of the named ones, never merged away first.
  const named = sorted.filter((item) => item.id !== null);
  const unnamed = sorted.filter((item) => item.id === null);
  const head = named.slice(0, maxItems);
  const rest = named.slice(maxItems);
  const items: SharesView['items'] = [...head];
  const restMinutes = rest.reduce((sum, item) => sum + item.minutes, 0);
  if (restMinutes > 0) items.push({ id: OTHER_SHARE_ID, name: labels.other, minutes: restMinutes });
  items.push(...unnamed);
  const rounded = items.map((item) => ({ ...item, minutes: Math.round(item.minutes) }));
  return {
    items: rounded,
    total: rounded.reduce((sum, item) => sum + item.minutes, 0),
    csv: {
      name: `time-by-${dimension}`,
      header: ['name', 'minutes'],
      rows: rounded.map((item) => [item.name, item.minutes]),
    },
  };
}
