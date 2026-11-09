import { Component, useMemo, type ErrorInfo, type ReactElement, type ReactNode } from 'react';
import { logger } from '@/services/logger';
import { ReactEChartsCore, chartRuntime, echarts } from './echartsCore';
import { useChartTheme, type ChartColors } from './useChartTheme';

interface BoundaryProps {
  message: string;
  children: ReactNode;
}

/** Keeps one failing chart (or a failed lazy load of ECharts) from replacing the whole page. */
export class ChartErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    logger.error('chart failed', { error: String(error), stack: info.componentStack });
  }

  override render(): ReactNode {
    if (this.state.failed) {
      return <p className="py-6 text-[13px] text-text-muted">{this.props.message}</p>;
    }
    return this.props.children;
  }
}

interface ChartProps {
  /**
   * Builds the ECharts option from the live token colours. It must be stable between renders
   * (wrap it in `useCallback` with the data it reads): the option is rebuilt when it changes or
   * when the theme does.
   */
  build: (colors: ChartColors) => object;
  /** Accessible description of what the chart shows. */
  label: string;
  height: number;
  className?: string;
}

/**
 * One themed ECharts canvas. Animation is off (calm, and cheap with thousands of points) and the
 * canvas follows the width of its container.
 */
export function Chart({ build, label, height, className }: ChartProps): ReactElement {
  const { theme, colors } = useChartTheme();
  const option = useMemo(() => ({ animation: false, ...build(colors) }), [build, colors]);
  return (
    <div role="img" aria-label={label} className={className}>
      <ReactEChartsCore
        echarts={echarts}
        option={option}
        theme={theme}
        notMerge
        lazyUpdate
        style={{ height, width: '100%' }}
        opts={{
          renderer: chartRuntime.renderer,
          ...(chartRuntime.width === undefined ? {} : { width: chartRuntime.width, height }),
        }}
      />
    </div>
  );
}
