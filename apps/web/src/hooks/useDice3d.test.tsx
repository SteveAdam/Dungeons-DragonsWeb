import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDisplaySettings } from '../state/displaySettings';
import { useDice3d } from './useDice3d';

const capability = vi.hoisted(() => ({ ok: true }));
const tray = vi.hoisted(() => ({ playDice: vi.fn(async (): Promise<string> => 'landed') }));
const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock('../lib/dice3d/capability', () => ({ deviceCanRoll3d: async () => capability.ok }));
vi.mock('../lib/dice3d/tray', () => tray);
vi.mock('./usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => motion.reduced }));

beforeEach(() => {
  capability.ok = true;
  motion.reduced = false;
  tray.playDice.mockClear();
  tray.playDice.mockResolvedValue('landed');
  useDisplaySettings.setState({ dice3d: false });
});

describe('useDice3d', () => {
  it('is off by default, and playing does nothing', async () => {
    const { result } = renderHook(() => useDice3d());
    expect(result.current.on).toBe(false);
    expect(await result.current.play([12])).toBe('unavailable');
    expect(tray.playDice).not.toHaveBeenCalled();
  });

  it('plays the server’s values when on and the device can', async () => {
    useDisplaySettings.setState({ dice3d: true });
    const { result } = renderHook(() => useDice3d());
    await waitFor(() => expect(result.current.on).toBe(true));
    expect(await result.current.play([7, 19])).toBe('landed');
    expect(tray.playDice).toHaveBeenCalledWith([7, 19], 20);
  });

  it('falls back without WebGL or on a weak device', async () => {
    useDisplaySettings.setState({ dice3d: true });
    capability.ok = false;
    const { result } = renderHook(() => useDice3d());
    await act(async () => {});
    expect(result.current.on).toBe(false);
  });

  it('falls back when reduced motion is asked for', async () => {
    useDisplaySettings.setState({ dice3d: true });
    motion.reduced = true;
    const { result } = renderHook(() => useDice3d());
    await act(async () => {});
    expect(result.current.on).toBe(false);
  });

  it('falls back after the library failed to load', async () => {
    useDisplaySettings.setState({ dice3d: true });
    tray.playDice.mockResolvedValue('unavailable');
    const { result } = renderHook(() => useDice3d());
    await waitFor(() => expect(result.current.on).toBe(true));
    await act(async () => {
      await result.current.play([3]);
    });
    expect(result.current.on).toBe(false);
  });
});
