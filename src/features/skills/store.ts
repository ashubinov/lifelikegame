import { create } from 'zustand';

/** What the tree dialog was opened for. */
export type TreeFormTarget = { mode: 'create' } | { mode: 'edit'; treeId: string };

/** What the skill dialog was opened for. */
export type SkillFormTarget =
  | {
      mode: 'create';
      treeId: string;
      /** Makes the new skill depend on this one ("add child skill"). */
      parentSkillId?: string;
    }
  | { mode: 'edit'; skillId: string };

interface SkillsUiState {
  /** The skill shown in the detail panel. */
  selectedSkillId: string | null;
  select: (id: string | null) => void;
  /** View mode locks the nodes in place; edit mode lets them be dragged and linked. */
  editMode: boolean;
  setEditMode: (value: boolean) => void;
  treeForm: TreeFormTarget | null;
  openTreeForm: (target: TreeFormTarget) => void;
  closeTreeForm: () => void;
  skillForm: SkillFormTarget | null;
  openSkillForm: (target: SkillFormTarget) => void;
  closeSkillForm: () => void;
  /** The "new tree" chooser (empty / template / AI). */
  newTreeOpen: boolean;
  setNewTreeOpen: (open: boolean) => void;
  /** The "add prerequisite" dialog, opened for the dependent skill. */
  prerequisiteDialogSkillId: string | null;
  openPrerequisiteDialog: (skillId: string | null) => void;
  /** The "create a task for this skill" dialog. */
  taskDialogSkillId: string | null;
  openTaskDialog: (skillId: string | null) => void;
  /** Skills that levelled up recently: their nodes pulse once the next time they render. */
  pulses: ReadonlyMap<string, number>;
  pulse: (skillId: string) => void;
  clearPulse: (skillId: string) => void;
}

export const useSkillsUi = create<SkillsUiState>()((set) => ({
  selectedSkillId: null,
  select: (id) => {
    set({ selectedSkillId: id });
  },
  editMode: false,
  setEditMode: (value) => {
    set({ editMode: value });
  },
  treeForm: null,
  openTreeForm: (target) => {
    set({ treeForm: target });
  },
  closeTreeForm: () => {
    set({ treeForm: null });
  },
  skillForm: null,
  openSkillForm: (target) => {
    set({ skillForm: target });
  },
  closeSkillForm: () => {
    set({ skillForm: null });
  },
  newTreeOpen: false,
  setNewTreeOpen: (open) => {
    set({ newTreeOpen: open });
  },
  prerequisiteDialogSkillId: null,
  openPrerequisiteDialog: (skillId) => {
    set({ prerequisiteDialogSkillId: skillId });
  },
  taskDialogSkillId: null,
  openTaskDialog: (skillId) => {
    set({ taskDialogSkillId: skillId });
  },
  pulses: new Map(),
  pulse: (skillId) => {
    set((state) => ({ pulses: new Map(state.pulses).set(skillId, Date.now()) }));
  },
  clearPulse: (skillId) => {
    set((state) => {
      if (!state.pulses.has(skillId)) return state;
      const next = new Map(state.pulses);
      next.delete(skillId);
      return { pulses: next };
    });
  },
}));
