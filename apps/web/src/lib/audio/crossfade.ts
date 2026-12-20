// P4-9: the arithmetic of a crossfade. Equal power (a quarter of a sine wave each way), so the loudness holds steady in
// the middle instead of dipping as two straight lines would.

export const MAX_CROSSFADE_SECONDS = 12;

export interface Fade {
  from: number;
  to: number;
  /** When the fade began, and how long it lasts, in seconds on the audio clock. */
  start: number;
  length: number;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Both decks' gains partway (0 to 1) through a crossfade. */
export function crossfadeGains(progress: number): { out: number; in: number } {
  const p = clamp01(progress);
  // cos(90°) is not quite 0 in floating point, and an outgoing track must end silent
  if (p === 1) return { out: 0, in: 1 };
  return { out: Math.cos((p * Math.PI) / 2), in: Math.sin((p * Math.PI) / 2) };
}

/** A fade's gain at a moment. A fade of 0 seconds is already over when it starts. */
export function fadeGain({ from, to, start, length }: Fade, now: number): number {
  if (length <= 0) return to;
  const gains = crossfadeGains((now - start) / length);
  return to >= from ? from + (to - from) * gains.in : to + (from - to) * gains.out;
}

/** A fade as evenly spaced samples, for AudioParam.setValueCurveAtTime. */
export function fadeCurve(from: number, to: number, samples = 64): Float32Array<ArrayBuffer> {
  return Float32Array.from({ length: samples }, (_, i) =>
    fadeGain({ from, to, start: 0, length: 1 }, i / (samples - 1)),
  );
}

/**
 * How long the crossfade into the next track lasts: what the DM chose, but never more than half of the track that is
 * ending, so a short track is heard at full volume at least once.
 */
export function fadeLength(setting: number, trackSeconds: number): number {
  const wanted = Math.min(MAX_CROSSFADE_SECONDS, Math.max(0, setting));
  return Number.isFinite(trackSeconds) && trackSeconds > 0 ? Math.min(wanted, trackSeconds / 2) : wanted;
}

/** Whether the track is close enough to its end to start the next one under it. */
export function shouldStartNext(position: number, trackSeconds: number, setting: number): boolean {
  const fade = fadeLength(setting, trackSeconds);
  return fade > 0 && Number.isFinite(trackSeconds) && trackSeconds > 0 && trackSeconds - position <= fade;
}
