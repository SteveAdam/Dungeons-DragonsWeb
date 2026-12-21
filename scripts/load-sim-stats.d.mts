export const TARGET_P95_MS: number;
export function percentile(values: readonly number[], p: number): number | null;
export function summary(times: readonly number[]): {
  deliveries: number;
  p50: number | null;
  p95: number | null;
  max: number | null;
};
