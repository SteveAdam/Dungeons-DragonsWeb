import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWakeLock, wakeLockSupported } from './useWakeLock';

class FakeLock extends EventTarget {
  release = vi.fn(async () => {
    this.dispatchEvent(new Event('release'));
  });
}
let locks: FakeLock[] = [];
const request = vi.fn();
let visible: DocumentVisibilityState = 'visible';

beforeEach(() => {
  locks = [];
  visible = 'visible';
  request.mockReset().mockImplementation(async () => {
    const lock = new FakeLock();
    locks.push(lock);
    return lock;
  });
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible);
});
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'wakeLock');
});

describe('useWakeLock', () => {
  it('holds the screen on while wanted, and lets go after', async () => {
    const { result, rerender } = renderHook(({ wanted }) => useWakeLock(wanted), { initialProps: { wanted: true } });
    await waitFor(() => expect(result.current).toBe(true));
    rerender({ wanted: false });
    expect(result.current).toBe(false);
    expect(locks[0].release).toHaveBeenCalledOnce();
  });

  it('asks again when the page comes back, since the browser lets go of a hidden page', async () => {
    const { result } = renderHook(() => useWakeLock(true));
    await waitFor(() => expect(result.current).toBe(true));
    visible = 'hidden';
    await act(() => locks[0].release());
    expect(result.current).toBe(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledTimes(1);
    visible = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(result.current).toBe(true));
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('says no when the device refuses', async () => {
    request.mockRejectedValue(new DOMException('low battery', 'NotAllowedError'));
    const { result } = renderHook(() => useWakeLock(true));
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(result.current).toBe(false);
  });

  it('does nothing where the browser cannot', () => {
    Reflect.deleteProperty(navigator, 'wakeLock');
    expect(wakeLockSupported()).toBe(false);
    expect(renderHook(() => useWakeLock(true)).result.current).toBe(false);
  });
});
