/**
 * CSV for the "Export CSV" menu of every chart. Excel in a Russian locale expects `;` between
 * cells and `,` inside numbers, other tools expect `,` and `.`: the delimiter is a setting and the
 * decimal mark follows it. The text starts with a byte-order mark so Excel reads the UTF-8.
 */

export const CSV_DELIMITERS = ['semicolon', 'comma'] as const;
export type CsvDelimiter = (typeof CSV_DELIMITERS)[number];

export type CsvCell = string | number | null | undefined;

/** One exportable table: the data behind a chart, as the chart shows it. */
export interface CsvTable {
  /** Base of the file name, e.g. `xp-over-time`. */
  name: string;
  header: string[];
  rows: CsvCell[][];
}

const BOM = '﻿';

function formatNumber(value: number, delimiter: CsvDelimiter): string {
  if (!Number.isFinite(value)) return '';
  // Up to 4 decimals, no trailing zeros: 0.1 + 0.2 must not export as 0.30000000000000004.
  const text = String(Math.round(value * 10_000) / 10_000);
  return delimiter === 'semicolon' ? text.replace('.', ',') : text;
}

function escapeCell(cell: CsvCell, delimiter: CsvDelimiter, separator: string): string {
  if (cell === null || cell === undefined) return '';
  let text = typeof cell === 'number' ? formatNumber(cell, delimiter) : cell;
  // A cell that starts like a formula would run in a spreadsheet ("CSV injection"): a leading
  // apostrophe keeps it text. Plain negative numbers were formatted above and are left alone.
  if (typeof cell === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (text.includes(separator) || /["\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

/** The table as CSV text (CRLF line ends, as RFC 4180 asks and Excel likes). */
export function toCsv(table: CsvTable, delimiter: CsvDelimiter): string {
  const separator = delimiter === 'semicolon' ? ';' : ',';
  const lines = [table.header, ...table.rows].map((row) =>
    row.map((cell) => escapeCell(cell, delimiter, separator)).join(separator),
  );
  return BOM + lines.join('\r\n') + '\r\n';
}

/** A file name for a table: `xp-over-time_2026-10-11_2026-11-09.csv`. */
export function csvFileName(table: CsvTable, from: string, to: string): string {
  const safe = table.name.replace(/[^a-zA-Z0-9_-]+/g, '-');
  return `${safe}_${from}_${to}.csv`;
}
