import { create } from 'zustand';
import type { LogicalDate } from '@/domain/time';

/** Where a click on an empty slot should create a task. */
export interface QuickAddPreset {
  /** Logical date the task lands on. */
  date: LogicalDate;
  /** `HH:mm`, or `null` for the all-day row. */
  time: string | null;
}

interface CalendarUiState {
  /** The date the calendar is centred on; `null` = today. Kept when switching views. */
  anchor: LogicalDate | null;
  setAnchor: (date: LogicalDate | null) => void;
  quickAdd: QuickAddPreset | null;
  openQuickAdd: (preset: QuickAddPreset) => void;
  closeQuickAdd: () => void;
}

export const useCalendarUi = create<CalendarUiState>()((set) => ({
  anchor: null,
  setAnchor: (date) => {
    set({ anchor: date });
  },
  quickAdd: null,
  openQuickAdd: (preset) => {
    set({ quickAdd: preset });
  },
  closeQuickAdd: () => {
    set({ quickAdd: null });
  },
}));
