import { describe, expect, it } from 'vitest';
import {
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  clampColumnWidth,
  committedWidth,
  isOnResizeEdge,
  sidePanelFits,
  widthForBorder,
} from './columns';

describe('column resizing', () => {
  it('keeps widths within the supported range', () => {
    expect(clampColumnWidth(10)).toBe(MIN_COLUMN_WIDTH);
    expect(clampColumnWidth(5000)).toBe(MAX_COLUMN_WIDTH);
    expect(clampColumnWidth(212.4)).toBe(212);
  });

  it('recognises a press on the right edge of a header, and only there', () => {
    expect(isOnResizeEdge(300, 300)).toBe(true);
    expect(isOnResizeEdge(296, 300)).toBe(true);
    expect(isOnResizeEdge(293, 300)).toBe(false);
    expect(isOnResizeEdge(310, 300)).toBe(false);
  });

  it('puts the dragged border under the pointer', () => {
    // First column starts at x = 100. Dragging the border after the 1st column to x = 300 → 200 px.
    expect(widthForBorder(300, 100, 0)).toBe(200);
    // The border after the 3rd column (index 2) at x = 700 → three columns of 200 px.
    expect(widthForBorder(700, 100, 2)).toBe(200);
    // Out of range values are clamped.
    expect(widthForBorder(110, 100, 0)).toBe(MIN_COLUMN_WIDTH);
    expect(widthForBorder(9000, 100, 0)).toBe(MAX_COLUMN_WIDTH);
  });

  it('stores "fit the window" (0) when the dragged width is not wider than what fits', () => {
    expect(committedWidth(150, 160.2)).toBe(0);
    expect(committedWidth(161, 160.2)).toBe(0);
    expect(committedWidth(260, 160.2)).toBe(260);
    expect(committedWidth(900, 160)).toBe(MAX_COLUMN_WIDTH);
  });
});

describe('sidePanelFits', () => {
  it('keeps the list when every day still gets its minimum width', () => {
    // 272 for the list + 64 axis + 7 × 120 = 1176
    expect(sidePanelFits(1176, 7)).toBe(true);
    expect(sidePanelFits(1600, 7)).toBe(true);
  });

  it('hides the list when the days would be squeezed', () => {
    expect(sidePanelFits(1175, 7)).toBe(false);
    expect(sidePanelFits(560, 7)).toBe(false);
    expect(sidePanelFits(900, 5)).toBe(false);
  });

  it('always fits in the day view of a normal window and before the row is measured', () => {
    expect(sidePanelFits(560, 1)).toBe(true);
    expect(sidePanelFits(0, 7)).toBe(true);
  });
});
