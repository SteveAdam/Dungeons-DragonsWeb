import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DiceEngine } from './engine';
import { LINGER_MS, MAX_MS, playDice, resetTray, TRAY_ID, type TrayDeps } from './tray';

afterEach(() => {
  resetTray();
  vi.useRealTimers();
});

/** A dice library stand-in: it remembers what it was told to land on, and settles when told to. */
function fakeEngine() {
  const thrown: string[] = [];
  let settle: () => void = () => {};
  const engine: DiceEngine = {
    roll: vi.fn(
      (notation: string) =>
        new Promise<unknown>(resolve => {
          thrown.push(notation);
          settle = () => resolve({ notation });
        }),
    ),
    clearDice: vi.fn(),
  };
  return { engine, thrown, settle: () => settle() };
}

function deps(engine: DiceEngine | Error): TrayDeps {
  return {
    loadEngine: vi.fn(() => (engine instanceof Error ? Promise.reject(engine) : Promise.resolve(engine))),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: h => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
}

describe('playDice', () => {
  it.each([[[1]], [[20]], [[7, 14]], [[20, 1]], [[11, 11]]])(
    'the dice land on the server’s values %j',
    async values => {
      vi.useFakeTimers();
      const f = fakeEngine();
      const played = playDice(values, 20, deps(f.engine));
      await vi.waitFor(() => expect(f.thrown).toHaveLength(1));
      expect(f.thrown[0]).toBe(`${values.length}d20@${values.join(',')}`);
      expect(document.getElementById(TRAY_ID)?.style.display).toBe('block');
      f.settle();
      await vi.advanceTimersByTimeAsync(LINGER_MS);
      expect(await played).toBe('landed');
      expect(f.engine.clearDice).toHaveBeenCalled();
      expect(document.getElementById(TRAY_ID)?.style.display).toBe('none');
      expect(document.getElementById(TRAY_ID)?.getAttribute('aria-hidden')).toBe('true');
    },
  );

  it('stops after the time limit', async () => {
    vi.useFakeTimers();
    const f = fakeEngine();
    const played = playDice([12], 20, deps(f.engine));
    await vi.waitFor(() => expect(f.thrown).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(MAX_MS);
    expect(await played).toBe('timed_out');
    expect(f.engine.clearDice).toHaveBeenCalled();
  });

  it('a tap skips it', async () => {
    const f = fakeEngine();
    const played = playDice([12], 20, deps(f.engine));
    await vi.waitFor(() => expect(f.thrown).toHaveLength(1));
    document.getElementById(TRAY_ID)!.click();
    expect(await played).toBe('skipped');
  });

  it('a library that fails to load leaves the 2D dice, and is not tried again', async () => {
    const d = deps(new Error('offline'));
    expect(await playDice([5], 20, d)).toBe('unavailable');
    expect(await playDice([5], 20, d)).toBe('unavailable');
    expect(d.loadEngine).toHaveBeenCalledTimes(1);
    expect(document.getElementById(TRAY_ID)?.style.display).toBe('none');
  });

  it('a throw that fails ends at once', async () => {
    const engine: DiceEngine = { roll: () => Promise.reject(new Error('no')), clearDice: vi.fn() };
    expect(await playDice([5], 20, deps(engine))).toBe('unavailable');
  });

  it('nothing is thrown for values it cannot show, or while dice are already rolling', async () => {
    const f = fakeEngine();
    const d = deps(f.engine);
    expect(await playDice([25], 20, d)).toBe('unavailable');
    expect(await playDice([1, 2, 3, 4, 5], 20, d)).toBe('unavailable');
    expect(d.loadEngine).not.toHaveBeenCalled();
    const first = playDice([3], 20, d);
    expect(await playDice([4], 20, d)).toBe('unavailable');
    await vi.waitFor(() => expect(f.thrown).toEqual(['1d20@3']));
    document.getElementById(TRAY_ID)!.click();
    await first;
  });
});
