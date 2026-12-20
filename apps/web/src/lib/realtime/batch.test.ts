import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BATCH_MS, createBatcher } from './batch';

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

const collect = () => {
  const sent: string[] = [];
  return { sent, send: (value: number, key: string) => void sent.push(`${key}${value}`) };
};

describe('createBatcher', () => {
  it('sends the first value at once', () => {
    const { sent, send } = collect();
    createBatcher(send).push('a', 1);
    expect(sent).toEqual(['a1']);
  });

  it('then one message per 100 ms, each with the newest value', () => {
    const { sent, send } = collect();
    const batch = createBatcher(send);
    for (let i = 1; i <= 25; i++) {
      batch.push('a', i);
      vi.advanceTimersByTime(10);
    }
    vi.advanceTimersByTime(BATCH_MS);
    expect(sent).toEqual(['a1', 'a10', 'a20', 'a25']);
  });

  it('always sends the last value, once', () => {
    const { sent, send } = collect();
    const batch = createBatcher(send);
    batch.push('a', 1);
    batch.push('a', 2);
    batch.push('a', 3);
    vi.advanceTimersByTime(BATCH_MS - 1);
    expect(sent).toEqual(['a1']);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual(['a1', 'a3']);
    vi.advanceTimersByTime(10_000);
    expect(sent).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps keys apart', () => {
    const { sent, send } = collect();
    const batch = createBatcher(send);
    batch.push('a', 1);
    batch.push('b', 1);
    batch.push('a', 2);
    batch.push('b', 2);
    vi.advanceTimersByTime(BATCH_MS);
    expect(sent).toEqual(['a1', 'b1', 'a2', 'b2']);
  });

  it('waits for a slow message before the next about the same thing', async () => {
    const sent: number[] = [];
    let arrive = () => {};
    const batch = createBatcher((value: number) => {
      sent.push(value);
      return new Promise<void>(done => (arrive = done));
    });
    batch.push('a', 1);
    batch.push('a', 2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([1]);
    arrive();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([1, 2]);
  });

  it('carries on after a message fails', async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const batch = createBatcher(send);
    batch.push('a', 1);
    batch.push('a', 2);
    await vi.advanceTimersByTimeAsync(BATCH_MS);
    expect(send).toHaveBeenLastCalledWith(2, 'a');
  });

  it('keeps to a limit over a longer time', () => {
    const { sent, send } = collect();
    const batch = createBatcher(send, { intervalMs: 100, limit: { max: 3, perMs: 10_000 } });
    for (let i = 1; i <= 50; i++) {
      batch.push('a', i);
      vi.advanceTimersByTime(100);
    }
    expect(sent).toEqual(['a1', 'a2', 'a3']);
    vi.advanceTimersByTime(5000);
    expect(sent).toEqual(['a1', 'a2', 'a3', 'a50']);
  });

  it('flush sends what waits now; cancel forgets it', () => {
    const { sent, send } = collect();
    const batch = createBatcher(send);
    batch.push('a', 1);
    batch.push('a', 2);
    batch.flush();
    expect(sent).toEqual(['a1', 'a2']);
    batch.push('a', 3);
    batch.cancel();
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual(['a1', 'a2']);
  });
});
