// P5-11: plays a roll the server has made as 3D dice over the page. The dice land on the server's values (the library
// is told them in advance), the animation lasts at most MAX_MS, and a tap skips it. Whatever happens (no engine, a
// failed load, a bad value) the promise resolves: the caller always shows the server's numbers itself.
import { forcedNotation } from './notation';
import { loadEngine as defaultLoadEngine, type DiceEngine } from './engine';

/** The longest the dice tumble, in milliseconds. */
export const MAX_MS = 1500;
/** How long the landed dice stay before they are cleared. */
export const LINGER_MS = 600;
export const TRAY_ID = 'dice-tray';

export type TrayOutcome = 'landed' | 'timed_out' | 'skipped' | 'unavailable';

export interface TrayDeps {
  loadEngine: (containerId: string) => Promise<DiceEngine>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
}

const DEFAULT_DEPS: TrayDeps = {
  loadEngine: defaultLoadEngine,
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

let engine: Promise<DiceEngine | null> | null = null;
let busy = false;

/** The tray: a layer over the whole page, hidden from assistive technology (the result is in the page's text). */
function tray(): HTMLElement {
  let el = document.getElementById(TRAY_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = TRAY_ID;
    el.setAttribute('aria-hidden', 'true');
    el.dataset.testid = 'dice-tray';
    Object.assign(el.style, { position: 'fixed', inset: '0', zIndex: '80', display: 'none', cursor: 'pointer' });
    document.body.appendChild(el);
  }
  return el;
}

/**
 * Throws dice that land on these values. Resolves 'landed' when they settled, 'timed_out' at MAX_MS, 'skipped' when
 * tapped, and 'unavailable' when the library could not be used (the 2D dice stand in).
 */
export async function playDice(
  values: readonly number[],
  sides = 20,
  deps: TrayDeps = DEFAULT_DEPS,
): Promise<TrayOutcome> {
  const notation = forcedNotation(values, sides);
  if (!notation || busy) return 'unavailable';
  busy = true;
  const el = tray();
  el.style.display = 'block'; // the library sizes itself from the container, so it must be showing
  try {
    engine ??= deps.loadEngine(TRAY_ID).catch(() => null);
    const box = await engine;
    if (!box) return 'unavailable';
    return await new Promise<TrayOutcome>(resolve => {
      let done = false;
      const finish = (outcome: TrayOutcome) => {
        if (done) return;
        done = true;
        deps.clearTimer(limit);
        el.removeEventListener('click', skip);
        resolve(outcome);
      };
      const skip = () => finish('skipped');
      // the dice are at rest by then; the library only calls them settled a moment later
      const limit = deps.setTimer(() => finish('timed_out'), MAX_MS);
      // a click, not a pointerdown: the click must land on the tray, not on what is under it once it hides
      el.addEventListener('click', skip);
      box.roll(notation).then(
        () => {
          if (done) return;
          // landed within the time: they stay a moment, still skippable
          deps.clearTimer(limit);
          deps.setTimer(() => finish('landed'), LINGER_MS);
        },
        () => finish('unavailable'),
      );
    }).finally(() => box.clearDice());
  } finally {
    el.style.display = 'none';
    busy = false;
  }
}

/** For tests: forget the engine and remove the tray. */
export function resetTray() {
  engine = null;
  busy = false;
  document.getElementById(TRAY_ID)?.remove();
}
