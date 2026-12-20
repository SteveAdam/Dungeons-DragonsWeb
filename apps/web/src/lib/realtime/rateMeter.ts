// P4-12: messages per second, for the Diagnostics panel.
const WINDOW_MS = 5000;

export interface RateMeter {
  tick(): void;
  /** The average over the last five seconds. */
  perSecond(): number;
  total(): number;
}

export function createRateMeter(now: () => number = Date.now): RateMeter {
  let times: number[] = [];
  let total = 0;
  const recent = () => {
    const from = now() - WINDOW_MS;
    times = times.filter(t => t > from);
    return times;
  };
  return {
    tick() {
      total++;
      times.push(now());
      // nobody is reading it most of the time, so it must not grow
      if (times.length > 2000) recent();
    },
    perSecond: () => recent().length / (WINDOW_MS / 1000),
    total: () => total,
  };
}
