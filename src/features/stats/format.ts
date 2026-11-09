import { useCallback } from 'react';
import type { Granularity } from '@/domain/stats/range';
import type { Delta, XpGroup } from '@/domain/stats/types';
import type { LogicalDate } from '@/domain/time';
import type { ChartColors } from '@/ui/charts/useChartTheme';
import { useFormatters } from '@/ui/useFormatters';

/** Axis / tooltip label of a time bucket: "7 нояб." for days and weeks, "нояб. 26" for months. */
export function useBucketLabel(granularity: Granularity): (key: LogicalDate) => string {
  const f = useFormatters();
  return useCallback(
    (key) => {
      if (granularity !== 'month') return f.shortDate(key);
      return new Intl.DateTimeFormat(f.locale, {
        month: 'short',
        year: '2-digit',
        timeZone: 'UTC',
      }).format(new Date(`${key}T00:00:00Z`));
    },
    [f, granularity],
  );
}

/** Colour of every XP source in the stacked chart, all from design tokens. */
export function xpGroupColors(colors: ChartColors): Record<XpGroup, string> {
  return {
    tasks: colors.accent,
    habits: colors.success,
    goals: colors.info,
    achievements: colors.legendary,
    other: colors.borderStrong,
    penalties: colors.danger,
  };
}

/** The sign and size of a change, for the little badge next to a number. */
export function deltaTone(delta: Delta | null): 'up' | 'down' | 'flat' | 'none' {
  if (!delta) return 'none';
  if (Math.abs(delta.abs) < 1e-9) return 'flat';
  return delta.abs > 0 ? 'up' : 'down';
}
