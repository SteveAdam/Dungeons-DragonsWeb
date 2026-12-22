// P5-11: whether this device should play 3D dice. They need WebGL and a device fast enough to animate them; anything
// else falls back to the 2D dice.

/** An average frame slower than this (about 25 frames a second) counts as a weak device. */
export const WEAK_FRAME_MS = 40;
/** How many frames the check times. */
export const SAMPLE_FRAMES = 12;

/** Whether a WebGL context can be made. */
export function hasWebGL(doc: Document = document): boolean {
  try {
    const canvas = doc.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

type Raf = (cb: (time: number) => void) => number;

/**
 * The usual time between animation frames, in milliseconds: the median over a few frames, so one long frame (a chunk
 * loading as a popup opens) does not make a quick device look slow.
 */
export function medianFrameMs(raf: Raf = cb => requestAnimationFrame(cb), frames = SAMPLE_FRAMES): Promise<number> {
  return new Promise(resolve => {
    const gaps: number[] = [];
    let last: number | null = null;
    const step = (time: number) => {
      if (last !== null) gaps.push(time - last);
      last = time;
      if (gaps.length < frames) {
        raf(step);
        return;
      }
      const sorted = [...gaps].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      resolve(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
    };
    raf(step);
  });
}

export interface CapabilityDeps {
  webgl: () => boolean;
  frameMs: () => Promise<number>;
}

const DEFAULT_DEPS: CapabilityDeps = { webgl: () => hasWebGL(), frameMs: () => medianFrameMs() };

let checked: Promise<boolean> | null = null;

/**
 * Whether 3D dice can play here: WebGL and a quick enough frame. A yes, and a missing WebGL, are kept for the page
 * load; a slow frame is checked again next time (the page may only have been busy).
 */
export function deviceCanRoll3d(deps: CapabilityDeps = DEFAULT_DEPS): Promise<boolean> {
  checked ??= (async () => {
    if (!deps.webgl()) return false;
    const quick = (await deps.frameMs()) <= WEAK_FRAME_MS;
    if (!quick) checked = null;
    return quick;
  })().catch(() => {
    checked = null;
    return false;
  });
  return checked;
}

/** For tests: forget the last check. */
export function resetCapability() {
  checked = null;
}
