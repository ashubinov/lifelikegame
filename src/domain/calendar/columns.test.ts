import { describe, expect, it } from 'vitest';
import {
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  clampColumnWidth,
  committedWidth,
  isOnResizeEdge,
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
