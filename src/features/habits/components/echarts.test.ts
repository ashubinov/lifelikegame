import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import * as echarts from 'echarts/core';
import { describe, expect, it } from 'vitest';
import { ReactEChartsCore, unwrapDefault } from './echarts';

describe('ECharts component import', () => {
  it('is a real React component, not the CommonJS module object', () => {
    // Regression: under Vite's dev pre-bundling the default import was `{ default: Component }`
    // and React crashed the habit page with "Element type is invalid … got: object".
    expect(typeof ReactEChartsCore).toBe('function');
    const markup = renderToStaticMarkup(
      createElement(ReactEChartsCore, { echarts, option: {}, style: { height: 10 } }),
    );
    expect(markup).toContain('<div');
  });

  it('unwraps a { default } module object and leaves everything else alone', () => {
    const Component = (): null => null;
    expect(unwrapDefault({ default: Component })).toBe(Component);
    expect(unwrapDefault(Component)).toBe(Component);
    const memoLike = { $$typeof: Symbol.for('react.memo'), type: Component };
    expect(unwrapDefault(memoLike)).toBe(memoLike);
  });
});
