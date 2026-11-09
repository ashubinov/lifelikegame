import { useMemo, useSyncExternalStore } from 'react';

/** The design tokens a chart needs, read from the live CSS variables (no hard-coded colours). */
export interface ChartColors {
  accent: string;
  text: string;
  muted: string;
  faint: string;
  surface: string;
  overlay: string;
  sunken: string;
  border: string;
  borderStrong: string;
  info: string;
  success: string;
  warning: string;
  danger: string;
  epic: string;
  legendary: string;
  fontSans: string;
}

const TOKENS: Record<keyof ChartColors, [string, string]> = {
  accent: ['--accent', '#7c8cff'],
  text: ['--text', '#e6e6e6'],
  muted: ['--text-muted', '#a0a0a8'],
  faint: ['--text-faint', '#74747c'],
  surface: ['--bg-elevated', '#1b1b1d'],
  overlay: ['--bg-overlay', '#202024'],
  sunken: ['--bg-sunken', '#141416'],
  border: ['--border', '#2a2a2e'],
  borderStrong: ['--border-strong', '#3a3a40'],
  info: ['--info', '#5aa9d6'],
  success: ['--success', '#5fb98a'],
  warning: ['--warning', '#d9a441'],
  danger: ['--danger', '#e0626b'],
  epic: ['--rarity-epic', '#a78bfa'],
  legendary: ['--rarity-legendary', '#e0a84a'],
  fontSans: ['--font-sans', 'sans-serif'],
};

function readColors(): ChartColors {
  const style = getComputedStyle(document.documentElement);
  const result = {} as ChartColors;
  for (const key of Object.keys(TOKENS) as (keyof ChartColors)[]) {
    const [name, fallback] = TOKENS[key];
    result[key] = style.getPropertyValue(name).trim() || fallback;
  }
  return result;
}

// The theme provider writes the tokens as inline styles and `data-*` attributes on the root
// element. Watching those is the one signal that covers every cause (theme, mode, accent, font,
// the OS scheme) and arrives after the new values are really in place.
let version = 0;
let cached: { version: number; colors: ChartColors } | undefined;
const listeners = new Set<() => void>();
let observer: MutationObserver | undefined;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!observer) {
    observer = new MutationObserver(() => {
      version += 1;
      for (const notify of listeners) notify();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'data-theme', 'data-mode'],
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      observer?.disconnect();
      observer = undefined;
    }
  };
}

function getSnapshot(): ChartColors {
  if (cached?.version !== version) cached = { version, colors: readColors() };
  return cached.colors;
}

/** The token values for charts, kept in step with the live CSS variables. */
export function useChartColors(): ChartColors {
  return useSyncExternalStore(subscribe, getSnapshot);
}

/** `color-mix` is understood by the canvas renderer's colour parser only for plain colours. */
export function withAlpha(color: string, alpha: number): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) {
    const value = Math.round(Math.min(1, Math.max(0, alpha)) * 255);
    return color + value.toString(16).padStart(2, '0');
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(color);
  if (rgb?.[1]) {
    const [r, g, b] = rgb[1].split(',').map((part) => part.trim());
    return `rgba(${String(r)}, ${String(g)}, ${String(b)}, ${String(alpha)})`;
  }
  return color;
}

/** An ECharts theme object built from the tokens. */
export function useChartTheme(): { theme: object; colors: ChartColors } {
  const colors = useChartColors();
  const theme = useMemo(
    () => ({
      color: [
        colors.accent,
        colors.info,
        colors.success,
        colors.warning,
        colors.epic,
        colors.legendary,
      ],
      backgroundColor: 'transparent',
      textStyle: { color: colors.muted, fontFamily: colors.fontSans, fontSize: 12 },
      categoryAxis: {
        axisLine: { lineStyle: { color: colors.border } },
        axisTick: { show: false },
        axisLabel: { color: colors.faint },
        splitLine: { show: false },
      },
      valueAxis: {
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: colors.faint },
        splitLine: { lineStyle: { color: colors.border, type: 'dashed', opacity: 0.7 } },
      },
      legend: {
        textStyle: { color: colors.muted },
        icon: 'roundRect',
        itemWidth: 10,
        itemHeight: 10,
      },
      tooltip: {
        backgroundColor: colors.overlay,
        borderColor: colors.border,
        borderWidth: 1,
        padding: [8, 10],
        textStyle: { color: colors.text, fontFamily: colors.fontSans, fontSize: 12 },
        extraCssText: 'box-shadow: var(--shadow-md); border-radius: var(--radius-md);',
      },
    }),
    [colors],
  );
  return { theme, colors };
}
