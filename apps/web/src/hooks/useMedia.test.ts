import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setViewport } from '../test/viewport';
import { useMedia } from './useMedia';

afterEach(() => vi.unstubAllGlobals());

describe('useMedia', () => {
  it.each([
    [360, 740, true, false, false],
    [600, 960, false, false, false],
    [768, 1024, false, false, false],
    [768, 600, false, true, false],
    [1024, 768, false, true, false],
    [1366, 768, false, true, true],
  ])('at %i x %i: phone %s, panes %s, desk %s', (width, height, phone, panes, desk) => {
    setViewport(width, height);
    expect(renderHook(() => useMedia('phone')).result.current).toBe(phone);
    expect(renderHook(() => useMedia('panes')).result.current).toBe(panes);
    expect(renderHook(() => useMedia('desk')).result.current).toBe(desk);
  });

  it('follows the screen as it changes', () => {
    const view = setViewport(360, 740);
    const { result } = renderHook(() => useMedia('phone'));
    act(() => view.resize(740, 360));
    expect(result.current).toBe(false);
  });

  it('is false where there is no matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(renderHook(() => useMedia('phone')).result.current).toBe(false);
  });
});
