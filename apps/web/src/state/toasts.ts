import { create } from 'zustand';

export interface Toast {
  id: number;
  message: string;
  /** P4-9: one thing to do about it, as a button. */
  action?: ToastAction;
}

export interface ToastAction {
  label: string;
  run: () => void;
}

interface ToastState {
  toasts: Toast[];
  push: (message: string, action?: ToastAction) => void;
  dismiss: (id: number) => void;
}

// a screen's worth: anything older gives way to what just happened
const MOST_SHOWN = 4;
let nextId = 1;

/** The short messages in the app shell's toast region. */
export const useToasts = create<ToastState>()(set => ({
  toasts: [],
  push: (message, action) =>
    set(s => ({ toasts: [...s.toasts, { id: nextId++, message, action }].slice(-MOST_SHOWN) })),
  dismiss: id => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })),
}));
