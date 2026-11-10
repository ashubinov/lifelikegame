import { create } from 'zustand';
import type { AiContextType, AiMode } from '@/domain/ai/types';

/** The small "what do you want?" dialog that two entry points show before the AI starts. */
export interface AskRequest {
  mode: Extract<AiMode, 'goal_interview' | 'skill_tree_builder'>;
  contextType?: AiContextType;
  contextId?: string;
}

interface AskState {
  request: AskRequest | null;
  show: (request: AskRequest) => void;
  close: () => void;
}

export const useAskAi = create<AskState>()((set) => ({
  request: null,
  show: (request) => {
    set({ request });
  },
  close: () => {
    set({ request: null });
  },
}));
