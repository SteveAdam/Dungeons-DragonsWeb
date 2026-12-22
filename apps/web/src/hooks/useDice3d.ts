// P5-11: 3D dice for a roll the server made. They play only when the "3D dice" setting is on, the person has not asked
// for reduced motion, and the device has WebGL and is quick enough; otherwise `on` is false and the 2D dice stay as
// they were. The values shown in text always come from the server, never from the animation.
import { useCallback, useEffect, useState } from 'react';
import { deviceCanRoll3d } from '../lib/dice3d/capability';
import type { TrayOutcome } from '../lib/dice3d/tray';
import { useDisplaySettings } from '../state/displaySettings';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

export interface Dice3d {
  /** Whether a roll will be shown as 3D dice. */
  on: boolean;
  /** Plays these server-rolled values; resolves when the dice are done (or at once when 3D dice are off). */
  play: (values: readonly number[], sides?: number) => Promise<TrayOutcome>;
}

export function useDice3d(): Dice3d {
  const setting = useDisplaySettings(s => s.dice3d);
  const reducedMotion = usePrefersReducedMotion();
  const wanted = setting && !reducedMotion;
  const [capable, setCapable] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!wanted || capable !== null) return;
    let live = true;
    void deviceCanRoll3d().then(ok => {
      if (live) setCapable(ok);
    });
    return () => {
      live = false;
    };
  }, [wanted, capable]);

  const on = wanted && capable === true && !failed;
  const play = useCallback(
    async (values: readonly number[], sides = 20): Promise<TrayOutcome> => {
      if (!on) return 'unavailable';
      // the library is loaded here, on the first roll, and never before
      const { playDice } = await import('../lib/dice3d/tray');
      const outcome = await playDice(values, sides).catch((): TrayOutcome => 'unavailable');
      if (outcome === 'unavailable') setFailed(true);
      return outcome;
    },
    [on],
  );
  return { on, play };
}
