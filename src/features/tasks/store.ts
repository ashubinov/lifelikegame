import { create } from 'zustand';

/** Which inline editor is open on a row. */
export type RowEditor = 'title' | 'date' | 'time';

interface TasksUiState {
  /** The row that has keyboard focus/selection. */
  selectedId: string | null;
  /** The task shown in the right-hand detail sheet. */
  detailId: string | null;
  /** Bumped on every request to show a detail sheet, so the panel can open itself. */
  detailTick: number;
  /** Row currently showing an inline editor. */
  editing: { id: string; field: RowEditor } | null;
  /** Incremented to ask the visible quick-add bar to take focus (`N`, Ctrl+N, palette). */
  quickAddFocusTick: number;
  /** Parents whose subtasks are collapsed (the default is expanded). */
  collapsed: ReadonlySet<string>;
  /** A delete waiting for the user's confirmation (`tasks.confirm_delete`). */
  pendingDelete: { id: string; title: string } | null;
  select: (id: string | null) => void;
  openDetail: (id: string | null) => void;
  startEdit: (id: string, field: RowEditor) => void;
  stopEdit: () => void;
  requestQuickAddFocus: () => void;
  toggleCollapsed: (id: string) => void;
  askDelete: (task: { id: string; title: string }) => void;
  cancelDelete: () => void;
}

export const useTasksUi = create<TasksUiState>()((set) => ({
  selectedId: null,
  detailId: null,
  detailTick: 0,
  editing: null,
  quickAddFocusTick: 0,
  collapsed: new Set<string>(),
  pendingDelete: null,
  select: (id) => {
    set({ selectedId: id });
  },
  openDetail: (id) => {
    set((state) =>
      id === null
        ? { detailId: null }
        : { detailId: id, selectedId: id, detailTick: state.detailTick + 1 },
    );
  },
  startEdit: (id, field) => {
    set({ editing: { id, field }, selectedId: id });
  },
  stopEdit: () => {
    set({ editing: null });
  },
  requestQuickAddFocus: () => {
    set((state) => ({ quickAddFocusTick: state.quickAddFocusTick + 1 }));
  },
  toggleCollapsed: (id) => {
    set((state) => {
      const next = new Set(state.collapsed);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { collapsed: next };
    });
  },
  askDelete: (task) => {
    set({ pendingDelete: { id: task.id, title: task.title } });
  },
  cancelDelete: () => {
    set({ pendingDelete: null });
  },
}));
