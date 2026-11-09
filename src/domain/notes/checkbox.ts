/**
 * Task checkboxes inside Markdown text.
 */

const CHECKBOX = /^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/;

/** Flips the checkbox on a 0-based line; returns `null` when the line has none. */
export function toggleCheckboxLine(text: string, lineIndex: number): string | null {
  const lines = text.split('\n');
  const line = lines[lineIndex];
  if (line === undefined) return null;
  const match = CHECKBOX.exec(line);
  if (!match) return null;
  lines[lineIndex] = line.replace(CHECKBOX, `$1[${match[2] === ' ' ? 'x' : ' '}]`);
  return lines.join('\n');
}

/** The text of a checklist line without its marker, for "convert line to task". */
export function checklistTitle(line: string): string {
  return line
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
    .replace(/^\[[ xX]\]\s+/, '')
    .replace(/\s+\^[A-Za-z0-9-]+\s*$/, '')
    .trim();
}
