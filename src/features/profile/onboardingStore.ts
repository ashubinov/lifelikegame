import { create } from 'zustand';

interface OnboardingState {
  /** Set by "run again" in Settings: the wizard shows even though it was completed before. */
  forced: boolean;
  open: () => void;
  close: () => void;
}

/** UI state of the onboarding wizard; whether it is *due* comes from `profile.onboardingCompleted`. */
export const useOnboardingUi = create<OnboardingState>()((set) => ({
  forced: false,
  open: () => {
    set({ forced: true });
  },
  close: () => {
    set({ forced: false });
  },
}));
