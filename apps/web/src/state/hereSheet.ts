// P4-11: whether the Here sheet over the phone's map is open. The bottom navigation (outside the page) and the sheet
// (on the page) both move it.
import { create } from 'zustand';

interface HereSheetState {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const useHereSheet = create<HereSheetState>()(set => ({ open: true, setOpen: open => set({ open }) }));
