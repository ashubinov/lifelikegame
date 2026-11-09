import type { ReactNode } from 'react';
import { create } from 'zustand';

export type ToastKind = 'info' | 'success' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastInput {
  kind?: ToastKind;
  title: string;
  description?: string;
  action?: ToastAction;
  /** A leading visual (an achievement's rarity ring) instead of the status dot. */
  icon?: ReactNode;
  /** Milliseconds on screen; `0` keeps it until dismissed. Default 5000 (errors 8000). */
  duration?: number;
}

export interface ToastItem extends Required<Pick<ToastInput, 'title' | 'duration'>> {
  id: string;
  kind: ToastKind;
  description?: string;
  action?: ToastAction;
  icon?: ReactNode;
}

/** At most this many toasts are visible; the oldest is dropped first. */
export const MAX_VISIBLE_TOASTS = 3;

interface ToastState {
  toasts: ToastItem[];
  show: (input: ToastInput) => string;
  dismiss: (id: string) => void;
  clear: () => void;
}

let counter = 0;

export const useToastStore = create<ToastState>()((set) => ({
  toasts: [],
  show: (input) => {
    counter += 1;
    const id = `toast-${String(counter)}`;
    const kind = input.kind ?? 'info';
    const item: ToastItem = {
      id,
      kind,
      title: input.title,
      description: input.description,
      action: input.action,
      icon: input.icon,
      duration: input.duration ?? (kind === 'error' ? 8000 : 5000),
    };
    set((state) => ({ toasts: [...state.toasts, item].slice(-MAX_VISIBLE_TOASTS) }));
    return id;
  },
  dismiss: (id) => {
    set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));
  },
  clear: () => {
    set({ toasts: [] });
  },
}));

/** Imperative API for code that is not a component. */
export const toast = {
  show: (input: ToastInput): string => useToastStore.getState().show(input),
  success: (title: string, description?: string): string =>
    useToastStore.getState().show({ kind: 'success', title, description }),
  error: (title: string, description?: string): string =>
    useToastStore.getState().show({ kind: 'error', title, description }),
  dismiss: (id: string): void => {
    useToastStore.getState().dismiss(id);
  },
};
