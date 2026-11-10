import { create } from 'zustand';

/** What is happening in a conversation right now (nothing of it is stored). */
export interface StreamState {
  running: boolean;
  /** The visible text of the answer being written. */
  text: string;
  /** Characters of hidden reasoning produced so far (a reasoning model, before its answer). */
  thinking: number;
  provider: { id: string; name: string; model: string } | null;
  /** "Switching to Groq…" lines of this turn. */
  switches: { from: string; to: string; reason: string }[];
  notice: 'json_mode' | 'recovered_proposal' | 'invalid_proposal' | null;
  error: Error | null;
}

export function emptyStream(): StreamState {
  return {
    running: false,
    text: '',
    thinking: 0,
    provider: null,
    switches: [],
    notice: null,
    error: null,
  };
}

interface AiUiState {
  /** The conversation shown in the panel and on the AI page. */
  activeId: string | null;
  streams: Record<string, StreamState>;
  /** Text waiting in the input box, per conversation ("Измени: …" from the proposal card). */
  drafts: Record<string, string>;
  /** Bumped to move the cursor into the input box. */
  focusTick: number;
  setActive: (id: string | null) => void;
  patchStream: (
    id: string,
    patch: Partial<StreamState> | ((current: StreamState) => Partial<StreamState>),
  ) => void;
  resetStream: (id: string) => void;
  setDraft: (id: string, text: string) => void;
  requestFocus: () => void;
}

export const useAiUi = create<AiUiState>()((set) => ({
  activeId: null,
  streams: {},
  drafts: {},
  focusTick: 0,
  setActive: (id) => {
    set({ activeId: id });
  },
  patchStream: (id, patch) => {
    set((state) => {
      const current = state.streams[id] ?? emptyStream();
      const next = typeof patch === 'function' ? patch(current) : patch;
      return { streams: { ...state.streams, [id]: { ...current, ...next } } };
    });
  },
  resetStream: (id) => {
    set((state) => ({ streams: { ...state.streams, [id]: emptyStream() } }));
  },
  setDraft: (id, text) => {
    set((state) => ({ drafts: { ...state.drafts, [id]: text } }));
  },
  requestFocus: () => {
    set((state) => ({ focusTick: state.focusTick + 1 }));
  },
}));

/** One shared object, so a selector for a conversation without a stream returns a stable value. */
const IDLE_STREAM: StreamState = emptyStream();

export function selectStream(id: string | null): (state: AiUiState) => StreamState {
  return (state) => (id ? (state.streams[id] ?? IDLE_STREAM) : IDLE_STREAM);
}
