// P4-11: keeps the screen from sleeping while `wanted` is true, where the browser can (Screen Wake Lock). The browser
// drops the lock whenever the page is hidden, so it is asked for again when the page comes back.
import { useEffect, useState } from 'react';

export const wakeLockSupported = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator;

/** Returns whether the screen is being kept on right now. */
export function useWakeLock(wanted: boolean): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!wanted || !wakeLockSupported()) return;
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    let over = false;
    const ask = async () => {
      if (over || asking || lock || document.visibilityState !== 'visible') return;
      asking = true;
      try {
        const got = await navigator.wakeLock.request('screen');
        if (over) {
          void got.release();
          return;
        }
        lock = got;
        setHeld(true);
        got.addEventListener('release', () => {
          lock = null;
          if (!over) setHeld(false);
        });
      } catch {
        // a low battery or a browser setting can refuse; the toggle then says the screen may sleep
      } finally {
        asking = false;
      }
    };
    void ask();
    const onVisible = () => void ask();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release();
      setHeld(false);
    };
  }, [wanted]);
  return held;
}
