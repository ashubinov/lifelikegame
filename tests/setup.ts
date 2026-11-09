import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Component tests opt in to jsdom with `// @vitest-environment jsdom`.
afterEach(() => {
  if (typeof document !== 'undefined') cleanup();
});

// jsdom has no ResizeObserver; Radix (Switch, Popover…) measures with it. A no-op is enough.
if (typeof window !== 'undefined' && !('ResizeObserver' in globalThis)) {
  class ResizeObserverStub {
    observe(): void {
      /* nothing to measure in jsdom */
    }
    unobserve(): void {
      /* nothing to measure in jsdom */
    }
    disconnect(): void {
      /* nothing to measure in jsdom */
    }
  }
  Object.assign(globalThis, { ResizeObserver: ResizeObserverStub });
}
