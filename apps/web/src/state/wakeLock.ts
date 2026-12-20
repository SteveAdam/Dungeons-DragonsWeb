import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface WakeLockState {
  /** Keep the screen on while a campaign is live. On until the person turns it off. */
  keepAwake: boolean;
  setKeepAwake: (on: boolean) => void;
}

export const WAKE_LOCK_KEY = 'dm-manager:keep-awake';

export const useWakeLockSetting = create<WakeLockState>()(
  persist(set => ({ keepAwake: true, setKeepAwake: keepAwake => set({ keepAwake }) }), {
    name: WAKE_LOCK_KEY,
    partialize: ({ keepAwake }) => ({ keepAwake }),
  }),
);
