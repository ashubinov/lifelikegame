import { Component, type ErrorInfo, type ReactNode } from 'react';
import { logger } from '@/services/logger';

interface ChartBoundaryProps {
  /** Calm text shown instead of the chart. */
  message: string;
  children: ReactNode;
}

/** Keeps a failing chart (or a failed lazy load of ECharts) from replacing the whole page. */
export class ChartBoundary extends Component<ChartBoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    logger.error('habit chart failed', { error: String(error), stack: info.componentStack });
  }

  override render(): ReactNode {
    if (this.state.failed) {
      return <p className="py-6 text-[13px] text-text-muted">{this.props.message}</p>;
    }
    return this.props.children;
  }
}
