// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useColumnResize } from './useColumnResize';

/** Three day headers at x = 100–200, 200–300, 300–400 inside a 600 px wide container. */
function Harness({
  onCommit,
  enabled = true,
}: {
  onCommit: (w: number) => void;
  enabled?: boolean;
}) {
  const { ref, liveWidth } = useColumnResize({ enabled, onCommit });
  return (
    <div
      ref={(element) => {
        ref.current = element;
        if (!element) return;
        element.getBoundingClientRect = () => new DOMRect(0, 0, 600, 300);
        Object.defineProperty(element, 'clientWidth', { value: 600, configurable: true });
        element.querySelectorAll<HTMLElement>('.fc-col-header-cell').forEach((cell, index) => {
          cell.getBoundingClientRect = () => new DOMRect(100 + index * 100, 0, 100, 40);
        });
      }}
      data-testid="grid"
    >
      {[0, 1, 2].map((index) => (
        <div key={index} className="fc-col-header-cell" data-testid={`day-${String(index)}`}>
          day
        </div>
      ))}
      <output data-testid="live">{liveWidth ?? 'none'}</output>
    </div>
  );
}

const press = (id: string, x: number): void => {
  fireEvent.pointerDown(screen.getByTestId(id), { clientX: x, button: 0, pointerId: 1 });
};

describe('useColumnResize', () => {
  it('drags the border between two days and commits the new width once', () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    const grid = screen.getByTestId('grid');

    // The border after the 2nd day is at x = 300; pressing 2 px left of it grabs it.
    press('day-1', 298);
    expect(screen.getByTestId('live')).toHaveTextContent('99'); // (298 − 100) / 2
    fireEvent.pointerMove(grid, { clientX: 500, pointerId: 1 });
    expect(screen.getByTestId('live')).toHaveTextContent('200'); // (500 − 100) / 2
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.pointerUp(grid, { clientX: 500, pointerId: 1 });
    expect(onCommit).toHaveBeenCalledOnce();
    expect(onCommit).toHaveBeenCalledWith(200);
    expect(screen.getByTestId('live')).toHaveTextContent('none');
  });

  it('stores "fit the window" (0) when the column is dragged no wider than what fits', () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    const grid = screen.getByTestId('grid');
    press('day-0', 198);
    fireEvent.pointerMove(grid, { clientX: 230, pointerId: 1 }); // 130 px: narrower than (600 − 100) / 3 ≈ 167
    fireEvent.pointerUp(grid, { clientX: 230, pointerId: 1 });
    expect(onCommit).toHaveBeenCalledWith(0);
  });

  it('ignores presses that are not on a border, and other mouse buttons', () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    const grid = screen.getByTestId('grid');
    press('day-1', 250); // the middle of a header
    fireEvent.pointerDown(screen.getByTestId('day-1'), { clientX: 298, button: 2, pointerId: 1 });
    expect(screen.getByTestId('live')).toHaveTextContent('none');
    fireEvent.pointerUp(grid, { clientX: 250, pointerId: 1 });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('a cancelled drag changes nothing', () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    const grid = screen.getByTestId('grid');
    press('day-1', 299);
    fireEvent.pointerMove(grid, { clientX: 450, pointerId: 1 });
    fireEvent.pointerCancel(grid, { pointerId: 1 });
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByTestId('live')).toHaveTextContent('none');
  });

  it('a double click on a border goes back to fitting the window', () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    fireEvent.doubleClick(screen.getByTestId('day-0'), { clientX: 199 });
    expect(onCommit).toHaveBeenCalledWith(0);
  });

  it('does nothing when disabled (the day view has a single column)', () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} enabled={false} />);
    press('day-1', 298);
    expect(screen.getByTestId('live')).toHaveTextContent('none');
  });
});
