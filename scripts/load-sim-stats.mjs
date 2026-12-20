// The numbers load-sim.mjs prints, apart so that they can be tested without a running stack.

/** NFR-3: a reveal reaches 95 of 100 people within this. */
export const TARGET_P95_MS = 1000;

/** The smallest value that at least `p` per cent of the values do not exceed (nearest rank). Null when there are none. */
export function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

export function summary(times) {
  const ms = p => {
    const v = percentile(times, p);
    return v === null ? null : Math.round(v);
  };
  return { deliveries: times.length, p50: ms(50), p95: ms(95), max: ms(100) };
}
