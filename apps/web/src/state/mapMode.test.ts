import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MAP_MODE_KEY, useMapMode, useMapModeStore } from './mapMode';

const ONE = 'campaign-one';
const TWO = 'campaign-two';

beforeEach(() => {
  localStorage.clear();
  useMapModeStore.setState({ modes: {} });
});

describe('map mode', () => {
  it('starts in prep for a campaign it has not seen', () => {
    const { result } = renderHook(() => useMapMode(ONE));
    expect(result.current[0]).toBe('prep');
  });

  it('switches to table and back', () => {
    const { result } = renderHook(() => useMapMode(ONE));
    act(() => result.current[1]('table'));
    expect(result.current[0]).toBe('table');
    act(() => result.current[1]('prep'));
    expect(result.current[0]).toBe('prep');
  });

  it('keeps each campaign’s mode apart', () => {
    const one = renderHook(() => useMapMode(ONE));
    const two = renderHook(() => useMapMode(TWO));
    act(() => one.result.current[1]('table'));
    expect(one.result.current[0]).toBe('table');
    expect(two.result.current[0]).toBe('prep');
  });

  it('follows a change of campaign', () => {
    useMapModeStore.setState({ modes: { [ONE]: 'table' } });
    const { result, rerender } = renderHook(({ id }) => useMapMode(id), { initialProps: { id: ONE } });
    expect(result.current[0]).toBe('table');
    rerender({ id: TWO });
    expect(result.current[0]).toBe('prep');
  });

  it('is saved in this browser, modes only', () => {
    const { result } = renderHook(() => useMapMode(ONE));
    act(() => result.current[1]('table'));
    const saved = JSON.parse(localStorage.getItem(MAP_MODE_KEY) ?? '{}');
    expect(saved.state).toEqual({ modes: { [ONE]: 'table' } });
  });

  it('comes back after a reload', async () => {
    localStorage.setItem(MAP_MODE_KEY, JSON.stringify({ state: { modes: { [TWO]: 'table' } }, version: 0 }));
    await useMapModeStore.persist.rehydrate();
    const { result } = renderHook(() => useMapMode(TWO));
    expect(result.current[0]).toBe('table');
  });
});
