/**
 * The `quote` widget shows one of the user's own quotes. Which one is a pure function of the clock
 * (and a counter for "every open"), so it stays put while the day goes on and changes at the
 * rotation boundary. No quotes are fetched from anywhere.
 */
import type { QuoteRotation } from './widgets';

/** Splits the text of the editor into quotes: one per line, blank lines dropped, trimmed. */
export function parseQuotes(text: string, maxLength: number, max: number): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().slice(0, maxLength))
    .filter((line) => line.length > 0)
    .slice(0, max);
}

/** A small stable hash so consecutive days do not just walk the list in order. */
function hash(value: number): number {
  let x = (value ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

/**
 * The index of the quote to show. `slot` identifies the rotation period: the logical date for
 * `daily`, date + hour for `hourly`, and a counter bumped on every open or "next" press for
 * `every_open`. Returns -1 for an empty list.
 */
export function quoteIndex(count: number, slot: number): number {
  if (count <= 0) return -1;
  return hash(slot) % count;
}

/** Days since 1970 for a `YYYY-MM-DD` logical date, as the daily slot. */
export function dailySlot(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function rotationSlot(
  rotation: QuoteRotation,
  date: string,
  hour: number,
  openCounter: number,
): number {
  if (rotation === 'daily') return dailySlot(date);
  if (rotation === 'hourly') return dailySlot(date) * 24 + hour;
  return openCounter;
}
