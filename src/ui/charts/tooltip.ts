/** Helpers for ECharts tooltip formatters, which return HTML. */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** User text (goal and habit names…) must never reach a tooltip unescaped. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

/** The slice of the callback parameter that the formatters here read. */
export interface TooltipParam {
  axisValueLabel?: string;
  seriesName?: string;
  name?: string;
  value?: unknown;
  marker?: string;
  percent?: number;
  data?: unknown;
}

/** A coloured dot, a name and a value on one line. */
export function tooltipRow(marker: string | undefined, name: string, value: string): string {
  return `<div style="display:flex;justify-content:space-between;gap:16px"><span>${marker ?? ''}${escapeHtml(name)}</span><b>${escapeHtml(value)}</b></div>`;
}

/** ECharts passes one param, or an array of them for an axis-triggered tooltip. */
export function asParams(params: unknown): TooltipParam[] {
  return (Array.isArray(params) ? params : [params]) as TooltipParam[];
}
