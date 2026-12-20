// P4-11: whether one of the app's named breakpoints matches now (styles/breakpoints.ts), kept up to date.
import { useCallback, useSyncExternalStore } from 'react';
import { MEDIA, type MediaName } from '../styles/breakpoints';

const query = (name: MediaName) =>
  typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(MEDIA[name]) : null;

export function useMedia(name: MediaName): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = query(name);
      list?.addEventListener?.('change', onChange);
      return () => list?.removeEventListener?.('change', onChange);
    },
    [name],
  );
  return useSyncExternalStore(
    subscribe,
    () => query(name)?.matches ?? false,
    () => false,
  );
}
