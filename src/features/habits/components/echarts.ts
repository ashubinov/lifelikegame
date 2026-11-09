import ReactEChartsCoreImport from 'echarts-for-react/lib/core';

/**
 * A default import of a CommonJS package that sets `__esModule` arrives as the module object
 * `{ default: Component }` under Vite's dev pre-bundling (and under plain Node), not as the
 * component itself — React then fails with "Element type is invalid … got: object". Components
 * that are themselves objects (memo, forwardRef) have no `default` key and pass through.
 */
export function unwrapDefault<T>(mod: T): T {
  if (typeof mod === 'object' && mod !== null && 'default' in mod) {
    const inner = (mod as { default?: unknown }).default;
    if (inner !== undefined) return inner as T;
  }
  return mod;
}

export const ReactEChartsCore = unwrapDefault(ReactEChartsCoreImport);
