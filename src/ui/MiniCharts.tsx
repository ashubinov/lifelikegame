import type { ReactElement } from 'react';

interface BarDatum {
  label: string;
  value: number;
}

interface BarChartProps {
  data: readonly BarDatum[];
  /** Accessible description of the whole chart. */
  label: string;
  height?: number;
}

/** Slim vertical bars drawn with theme tokens (design system §1: calm, no chart chrome). */
export function MiniBarChart({ data, label, height = 96 }: BarChartProps): ReactElement {
  const max = Math.max(1, ...data.map((item) => item.value));
  const gap = 4;
  const width = Math.max(1, data.length) * 18;
  const barWidth = 18 - gap;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      preserveAspectRatio="none"
      className="h-24 w-full"
    >
      <line
        x1="0"
        x2={width}
        y1={height - 0.5}
        y2={height - 0.5}
        stroke="var(--border)"
        strokeWidth="1"
      />
      {data.map((item, index) => {
        const barHeight = item.value > 0 ? Math.max(2, (item.value / max) * (height - 4)) : 0;
        return (
          <rect
            key={`${item.label}-${String(index)}`}
            x={index * 18 + gap / 2}
            y={height - 1 - barHeight}
            width={barWidth}
            height={barHeight}
            rx="2"
            fill="var(--accent)"
            opacity={item.value > 0 ? 0.85 : 0}
          >
            <title>{`${item.label}: ${String(item.value)}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

interface Point {
  x: number;
  y: number;
}

interface LineChartProps {
  points: readonly Point[];
  label: string;
  /** A dashed horizontal reference line (e.g. the target value). */
  reference?: number;
  height?: number;
}

/** A thin line with dots; the vertical range always includes the reference line. */
export function MiniLineChart({
  points,
  label,
  reference,
  height = 96,
}: LineChartProps): ReactElement {
  const width = 240;
  const pad = 6;
  if (points.length === 0) return <svg role="img" aria-label={label} className="h-24 w-full" />;
  const ys = [...points.map((point) => point.y), ...(reference === undefined ? [] : [reference])];
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys, minY + 1);
  const minX = Math.min(...points.map((point) => point.x));
  const maxX = Math.max(...points.map((point) => point.x), minX + 1);
  const px = (x: number): number => pad + ((x - minX) / (maxX - minX)) * (width - pad * 2);
  const py = (y: number): number =>
    height - pad - ((y - minY) / (maxY - minY)) * (height - pad * 2);
  const path = points
    .map(
      (point, index) =>
        `${index === 0 ? 'M' : 'L'}${px(point.x).toFixed(1)} ${py(point.y).toFixed(1)}`,
    )
    .join(' ');

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      preserveAspectRatio="none"
      className="h-24 w-full"
    >
      {reference !== undefined ? (
        <line
          x1={pad}
          x2={width - pad}
          y1={py(reference)}
          y2={py(reference)}
          stroke="var(--border-strong)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
      ) : null}
      <path d={path} fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeLinejoin="round" />
      {points.map((point, index) => (
        <circle
          key={index}
          cx={px(point.x)}
          cy={py(point.y)}
          r="2.5"
          fill="var(--bg-elevated)"
          stroke="var(--accent)"
          strokeWidth="1.5"
        />
      ))}
    </svg>
  );
}
