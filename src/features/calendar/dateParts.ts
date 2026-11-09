/**
 * FullCalendar hands over `Date` objects in the machine's local time. These read them back as the
 * plain `YYYY-MM-DD` / `HH:mm` strings the rest of the app uses.
 */
const pad = (n: number): string => String(n).padStart(2, '0');

export function localDate(date: Date): string {
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function localTime(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
