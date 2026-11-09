/**
 * ECharts, imported module by module (docs/decisions.md, M3): only the chart types the app draws
 * are registered, so the bundle stays small. Everything that renders a chart goes through
 * `Chart.tsx`, which is itself loaded lazily by the pages, so Today and the shell never pay for it.
 */
import { BarChart, HeatmapChart, LineChart, PieChart, RadarChart } from 'echarts/charts';
import {
  CalendarComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  MarkPointComponent,
  RadarComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import ReactEChartsCoreImport from 'echarts-for-react/lib/core';

echarts.use([
  BarChart,
  HeatmapChart,
  LineChart,
  PieChart,
  RadarChart,
  CalendarComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  MarkPointComponent,
  RadarComponent,
  TooltipComponent,
  VisualMapComponent,
  CanvasRenderer,
]);

/**
 * A default import of a CommonJS package that sets `__esModule` arrives as the module object
 * `{ default: Component }` under Vite's dev pre-bundling, not as the component itself — React then
 * fails with "Element type is invalid … got: object". Components that are themselves objects
 * (memo, forwardRef) have no `default` key and pass through.
 */
export function unwrapDefault<T>(mod: T): T {
  if (typeof mod === 'object' && mod !== null && 'default' in mod) {
    const inner = (mod as { default?: unknown }).default;
    if (inner !== undefined) return inner as T;
  }
  return mod;
}

export const ReactEChartsCore = unwrapDefault(ReactEChartsCoreImport);

/**
 * How charts are drawn. The app uses canvas and follows its container; component tests switch to
 * SVG with a fixed width (jsdom has neither a canvas nor a layout) to run the real ECharts over
 * every option and catch a chart type or component that was never registered.
 */
export const chartRuntime: { renderer: 'canvas' | 'svg'; width: number | undefined } = {
  renderer: 'canvas',
  width: undefined,
};
export { echarts };
