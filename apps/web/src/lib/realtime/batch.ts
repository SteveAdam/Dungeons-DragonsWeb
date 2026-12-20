// P4-12: event batching. Things that change many times a second (a fog stroke being drawn, a token nudged along, hit
// points clicked down) go out at most once per interval for each key, and the last value always goes out. A key is one
// thing: one stroke, one token, one character.

/** The shortest gap between two messages about the same thing. */
export const BATCH_MS = 100;

export interface BatchOptions {
  intervalMs?: number;
  /** At most `max` sends of a key in any `perMs`, on top of the interval. */
  limit?: { max: number; perMs: number };
  now?: () => number;
}

export interface Batcher<V> {
  /** Sends at once if this key has been quiet; otherwise keeps the value, and sends the newest one when it may. */
  push(key: string, value: V): void;
  /** Sends everything that is waiting now. */
  flush(): void;
  /** Forgets everything that is waiting. */
  cancel(): void;
}

interface Entry<V> {
  waiting: { value: V } | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** A send is on its way: the next waits for it, so two messages about one thing cannot overtake each other. */
  busy: boolean;
  sentAt: number[];
}

// finished strokes and tokens are forgotten once there are this many keys
const MANY_KEYS = 50;

export function createBatcher<V>(
  send: (value: V, key: string) => unknown,
  { intervalMs = BATCH_MS, limit, now = Date.now }: BatchOptions = {},
): Batcher<V> {
  const entries = new Map<string, Entry<V>>();
  const memoryMs = Math.max(intervalMs, limit?.perMs ?? 0);

  function delayFor(entry: Entry<V>): number {
    const time = now();
    entry.sentAt = entry.sentAt.filter(t => time - t < memoryMs);
    const last = entry.sentAt[entry.sentAt.length - 1];
    let delay = last === undefined ? 0 : last + intervalMs - time;
    if (limit && entry.sentAt.length >= limit.max) {
      delay = Math.max(delay, entry.sentAt[entry.sentAt.length - limit.max] + limit.perMs - time);
    }
    return delay;
  }

  function schedule(key: string, entry: Entry<V>) {
    if (!entry.waiting || entry.busy || entry.timer !== undefined) return;
    const delay = delayFor(entry);
    if (delay <= 0) fire(key, entry);
    else entry.timer = setTimeout(() => fire(key, entry), delay);
  }

  function fire(key: string, entry: Entry<V>) {
    clearTimeout(entry.timer);
    entry.timer = undefined;
    if (!entry.waiting) return;
    const { value } = entry.waiting;
    entry.waiting = null;
    entry.sentAt.push(now());
    entry.busy = true;
    const done = () => {
      entry.busy = false;
      schedule(key, entry);
    };
    let result: unknown;
    try {
      result = send(value, key);
    } catch {
      result = undefined;
    }
    // a message that fails is not sent again: the next one, or the saved state, puts things right
    if (result instanceof Promise) result.then(done, done);
    else done();
  }

  function tidy() {
    const time = now();
    for (const [key, entry] of entries) {
      const last = entry.sentAt[entry.sentAt.length - 1] ?? 0;
      if (!entry.waiting && !entry.busy && time - last >= memoryMs) entries.delete(key);
    }
  }

  return {
    push(key, value) {
      if (entries.size > MANY_KEYS) tidy();
      let entry = entries.get(key);
      if (!entry) {
        entry = { waiting: null, timer: undefined, busy: false, sentAt: [] };
        entries.set(key, entry);
      }
      entry.waiting = { value };
      schedule(key, entry);
    },
    flush() {
      for (const [key, entry] of entries) fire(key, entry);
    },
    cancel() {
      for (const entry of entries.values()) {
        clearTimeout(entry.timer);
        entry.timer = undefined;
        entry.waiting = null;
      }
    },
  };
}
