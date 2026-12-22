import { beforeEach, describe, expect, it } from 'vitest';
import { deviceCanRoll3d, hasWebGL, medianFrameMs, resetCapability, WEAK_FRAME_MS } from './capability';

beforeEach(() => resetCapability());

/** A requestAnimationFrame whose frames come these many milliseconds apart, the last gap repeating. */
function frames(...gaps: number[]) {
  let t = 0;
  let i = 0;
  return (cb: (time: number) => void) => {
    t += i === 0 ? 0 : gaps[Math.min(i - 1, gaps.length - 1)];
    i++;
    const now = t;
    queueMicrotask(() => cb(now));
    return 0;
  };
}

describe('capability', () => {
  it('times the frames by their median, so one long frame does not count', async () => {
    expect(await medianFrameMs(frames(16), 5)).toBe(16);
    expect(await medianFrameMs(frames(50), 5)).toBe(50);
    expect(await medianFrameMs(frames(400, 16), 5)).toBe(16);
    expect(await medianFrameMs(frames(10, 20), 4)).toBe(20);
  });

  it('needs WebGL', async () => {
    expect(await deviceCanRoll3d({ webgl: () => false, frameMs: async () => 16 })).toBe(false);
  });

  it('turns weak devices away, but checks again next time', async () => {
    let ms = WEAK_FRAME_MS + 1;
    const deps = { webgl: () => true, frameMs: async () => ms };
    expect(await deviceCanRoll3d(deps)).toBe(false);
    ms = 16;
    expect(await deviceCanRoll3d(deps)).toBe(true);
  });

  it('lets a capable device roll, and checks once', async () => {
    let calls = 0;
    const deps = { webgl: () => (calls++, true), frameMs: async () => 16 };
    expect(await deviceCanRoll3d(deps)).toBe(true);
    expect(await deviceCanRoll3d(deps)).toBe(true);
    expect(calls).toBe(1);
  });

  it('a failing check means no 3D dice', async () => {
    expect(
      await deviceCanRoll3d({
        webgl: () => true,
        frameMs: () => Promise.reject(new Error('no frames')),
      }),
    ).toBe(false);
  });

  it('jsdom has no WebGL', () => {
    expect(hasWebGL()).toBe(false);
  });
});
