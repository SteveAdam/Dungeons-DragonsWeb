// P4-7: autosave. A change is saved `delay` ms after the last keystroke; the status says where it stands. A save that
// meets a conflict (the page changed elsewhere) stops autosaving until the writer chooses: keep theirs, or overwrite.
import { useCallback, useEffect, useRef, useState } from 'react';
import { friendlyMessage } from '../data/errors';
import { PageConflict } from '../data/pages';

export type AutosaveStatus = 'saved' | 'unsaved' | 'saving' | 'conflict' | 'error';

export interface Autosave<T, C> {
  status: AutosaveStatus;
  /** Why the last save failed (status error). */
  error: string | null;
  /** The version saved elsewhere (status conflict). */
  conflict: C | null;
  /** Saves now if there is anything to save; true when everything is saved. */
  flush: () => Promise<boolean>;
  /**
   * After a conflict. `{ take }`: the caller has switched to the other version (its value is now `take`), so nothing
   * needs saving. 'overwrite': the caller has moved its version on, and its own text is saved over theirs now.
   */
  resolve: (choice: { take: T } | 'overwrite') => void;
}

interface Options<T> {
  delay?: number;
  equal?: (a: T, b: T) => boolean;
  /** Off: nothing is saved (a reader, or a page still loading). */
  enabled?: boolean;
}

export function useAutosave<T>(
  value: T,
  save: (value: T) => Promise<void>,
  { delay = 1500, equal = Object.is, enabled = true }: Options<T> = {},
): Autosave<T, PageConflict['current']> {
  const lastSaved = useRef(value);
  const latest = useRef(value);
  const saveRef = useRef(save);
  const equalRef = useRef(equal);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const [status, setStatusState] = useState<AutosaveStatus>('saved');
  // The status is set only when it changes. Setting it on every keystroke (even to the same value) schedules an
  // update from an effect per keystroke; a fast burst of typing then passes React's limit of nested updates, and
  // React drops one, which is a lost character (seen in CI, P4-7).
  const current = useRef<AutosaveStatus>('saved');
  const setStatus = useCallback((next: AutosaveStatus) => {
    if (current.current === next) return;
    current.current = next;
    setStatusState(next);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<PageConflict['current'] | null>(null);
  const blocked = useRef(false);

  useEffect(() => {
    latest.current = value;
    saveRef.current = save;
    equalRef.current = equal;
  });

  const run = useCallback(async (): Promise<boolean> => {
    if (blocked.current) return false;
    if (inFlight.current) await inFlight.current;
    const v = latest.current;
    if (equalRef.current(v, lastSaved.current)) {
      setStatus('saved');
      return true;
    }
    setStatus('saving');
    setError(null);
    const attempt = (async () => {
      try {
        await saveRef.current(v);
        lastSaved.current = v;
        setStatus(equalRef.current(latest.current, v) ? 'saved' : 'unsaved');
        return true;
      } catch (e) {
        if (e instanceof PageConflict) {
          blocked.current = true;
          setConflict(e.current);
          setStatus('conflict');
        } else {
          setError(friendlyMessage(e));
          setStatus('error');
        }
        return false;
      }
    })();
    inFlight.current = attempt;
    const ok = await attempt;
    inFlight.current = null;
    return ok;
  }, [setStatus]);

  useEffect(() => {
    if (!enabled || blocked.current) return;
    if (equal(value, lastSaved.current)) {
      if (current.current === 'unsaved') setStatus('saved');
      return;
    }
    if (current.current !== 'saving') setStatus('unsaved');
    const timer = setTimeout(() => void run(), delay);
    return () => clearTimeout(timer);
    // `equal` is read through a ref inside run; here it only compares
  }, [value, enabled, delay, run]); // eslint-disable-line react-hooks/exhaustive-deps

  // leaving the page saves what is left, as a last attempt
  useEffect(
    () => () => {
      if (!blocked.current && !equalRef.current(latest.current, lastSaved.current)) void run();
    },
    [run],
  );

  const resolve = useCallback(
    (choice: { take: T } | 'overwrite') => {
      blocked.current = false;
      setConflict(null);
      if (choice === 'overwrite') {
        void run();
      } else {
        lastSaved.current = choice.take;
        setStatus('saved');
      }
    },
    [run, setStatus],
  );

  return { status, error, conflict, flush: run, resolve };
}

/** What the status line says. */
export const AUTOSAVE_WORDS: Record<AutosaveStatus, string> = {
  saved: 'Saved',
  unsaved: 'Unsaved changes',
  saving: 'Saving…',
  conflict: 'Changed elsewhere',
  error: 'Not saved',
};
