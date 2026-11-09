/**
 * Daily notes (docs/features/notes-and-graph.md "Special notes", docs/obsidian.md "Daily notes
 * compatibility"). The file name format is Moment.js-style, like Obsidian's Daily Notes plugin.
 */
import { addDays, isLogicalDate, type LogicalDate } from '../time';
import { joinPath, stripMd } from './paths';

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

function parts(date: LogicalDate): { y: number; m: number; d: number } {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return { y, m, d };
}

/** ISO week number and week-year of a date. */
function isoWeek(date: LogicalDate): { year: number; week: number } {
  const { y, m, d } = parts(date);
  const day = new Date(Date.UTC(y, m - 1, d));
  const dow = day.getUTCDay() || 7;
  day.setUTCDate(day.getUTCDate() + 4 - dow);
  const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((day.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return { year: day.getUTCFullYear(), week };
}

const TOKENS: Record<string, (date: LogicalDate) => string> = {
  YYYY: (date) => pad(parts(date).y, 4),
  YY: (date) => pad(parts(date).y % 100),
  MM: (date) => pad(parts(date).m),
  M: (date) => String(parts(date).m),
  DD: (date) => pad(parts(date).d),
  D: (date) => String(parts(date).d),
  GGGG: (date) => pad(isoWeek(date).year, 4),
  gggg: (date) => pad(isoWeek(date).year, 4),
  WW: (date) => pad(isoWeek(date).week),
  ww: (date) => pad(isoWeek(date).week),
  W: (date) => String(isoWeek(date).week),
  w: (date) => String(isoWeek(date).week),
};
const TOKEN_ORDER = ['YYYY', 'GGGG', 'gggg', 'YY', 'MM', 'DD', 'WW', 'ww', 'M', 'D', 'W', 'w'];

/** Tokens of a Moment-style format; `[text]` is literal. */
function tokenize(format: string): { token: string | null; text: string }[] {
  const out: { token: string | null; text: string }[] = [];
  let i = 0;
  while (i < format.length) {
    if (format[i] === '[') {
      const end = format.indexOf(']', i);
      if (end > i) {
        out.push({ token: null, text: format.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    const token = TOKEN_ORDER.find((t) => format.startsWith(t, i));
    if (token) {
      out.push({ token, text: token });
      i += token.length;
    } else {
      out.push({ token: null, text: format[i] ?? '' });
      i += 1;
    }
  }
  return out;
}

/** `formatDate('YYYY-MM-DD', '2026-11-09') → '2026-11-09'`. */
export function formatDateWith(format: string, date: LogicalDate): string {
  return tokenize(format)
    .map(({ token, text }) => (token ? (TOKENS[token]?.(date) ?? text) : text))
    .join('');
}

/** `Journal/2026-11-09.md` (the format may contain `/` to nest, e.g. `YYYY/MM/YYYY-MM-DD`). */
export function dailyNotePath(folder: string, format: string, date: LogicalDate): string {
  return `${joinPath(folder, formatDateWith(format, date))}.md`;
}

/** A regular expression matching file names produced by `format` (path inside the daily folder). */
function formatPattern(format: string): RegExp {
  const source = tokenize(format)
    .map(({ token, text }) => {
      if (!token) return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (token === 'YYYY' || token === 'GGGG' || token === 'gggg') return '(\\d{4})';
      if (token === 'M' || token === 'D' || token === 'W' || token === 'w') return '(\\d{1,2})';
      return '(\\d{2})';
    })
    .join('');
  return new RegExp(`^${source}$`);
}

/** The date a daily-note path stands for, or `null` when the path does not match the format. */
export function parseDailyPath(folder: string, format: string, path: string): LogicalDate | null {
  const prefix = folder === '' ? '' : `${folder}/`;
  if (!path.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  const rest = stripMd(path.slice(prefix.length));
  const match = formatPattern(format).exec(rest);
  if (!match) return null;
  const tokens = tokenize(format).filter((t) => t.token);
  let year: number | null = null;
  let month: number | null = null;
  let day: number | null = null;
  for (const [index, { token }] of tokens.entries()) {
    const value = Number(match[index + 1]);
    if (token === 'YYYY') year = value;
    else if (token === 'YY') year = 2000 + value;
    else if (token === 'MM' || token === 'M') month = value;
    else if (token === 'DD' || token === 'D') day = value;
  }
  if (year === null || month === null || day === null) return null;
  const date = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
  return isLogicalDate(date) ? date : null;
}

/** Whether `path` is a daily note under the configured folder and format. */
export function isDailyPath(folder: string, format: string, path: string): boolean {
  return parseDailyPath(folder, format, path) !== null;
}

export interface TemplateVars {
  date: LogicalDate;
  title?: string;
  time?: string;
  /** Rendered lists for `{{tasks_today}}` and `{{habits_today}}`. */
  tasksToday?: string;
  habitsToday?: string;
}

/** Fills `{{date}}`, `{{date:FORMAT}}`, `{{title}}`, `{{time}}`, `{{tasks_today}}`, `{{habits_today}}`. */
export function renderTemplate(template: string, vars: TemplateVars): string {
  return template.replace(
    /\{\{\s*([a-z_]+)(?::([^}]+?))?\s*\}\}/gi,
    (whole, name: string, arg?: string) => {
      switch (name.toLowerCase()) {
        case 'date':
          return formatDateWith(arg ?? 'YYYY-MM-DD', vars.date);
        case 'yesterday':
          return formatDateWith(arg ?? 'YYYY-MM-DD', addDays(vars.date, -1));
        case 'tomorrow':
          return formatDateWith(arg ?? 'YYYY-MM-DD', addDays(vars.date, 1));
        case 'title':
          return vars.title ?? '';
        case 'time':
          return vars.time ?? '';
        case 'tasks_today':
          return vars.tasksToday ?? '';
        case 'habits_today':
          return vars.habitsToday ?? '';
        default:
          return whole;
      }
    },
  );
}

export interface DailyNotesConfig {
  folder?: string;
  format?: string;
  template?: string;
}

/** Reads Obsidian's `.obsidian/daily-notes.json` (any invalid content gives `{}`). */
export function parseDailyNotesConfig(json: string): DailyNotesConfig {
  try {
    const data: unknown = JSON.parse(json);
    if (typeof data !== 'object' || data === null) return {};
    const record = data as Record<string, unknown>;
    const out: DailyNotesConfig = {};
    if (typeof record.folder === 'string' && record.folder.trim() !== '') {
      out.folder = record.folder.trim().replace(/^\/+|\/+$/g, '');
    }
    if (typeof record.format === 'string' && record.format.trim() !== '') {
      out.format = record.format.trim();
    }
    if (typeof record.template === 'string' && record.template.trim() !== '') {
      out.template = record.template.trim().replace(/^\/+/, '');
    }
    return out;
  } catch {
    return {};
  }
}
