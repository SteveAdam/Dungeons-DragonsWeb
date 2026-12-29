import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listRequests, type CheckRequest } from '../data/dialogue';
import type { RollRow } from '../data/rolls';
import { ANSWER_POLL_MS, useCheckRequests, waitingForAnswers } from './useDialogue';

vi.mock('../data/dialogue', async importOriginal => ({
  ...(await importOriginal<typeof import('../data/dialogue')>()),
  listRequests: vi.fn(),
}));
// the roll's realtime event never comes: the case this covers
vi.mock('../data/rolls', () => ({ subscribeToRolls: vi.fn(() => () => {}) }));

// made-up fixtures
const request = (answered: string[], status: CheckRequest['status'] = 'open'): CheckRequest => ({
  id: 'r1',
  characterIds: ['c1', 'c2'],
  key: 'perception',
  kind: 'check',
  dc: 12,
  mode: 'normal',
  reason: null,
  showOdds: false,
  prompt: 'Spot the snare',
  status,
  npcId: 'n1',
  createdAt: '2026-12-29T12:00:00.000Z',
  answers: answered.map(characterId => ({ characterId, roll: { total: 15, success: true } as RollRow })),
});

describe('waiting for answers', () => {
  it('is true only while an open check lacks someone’s answer', () => {
    expect(waitingForAnswers(undefined)).toBe(false);
    expect(waitingForAnswers([request(['c1'])])).toBe(true);
    expect(waitingForAnswers([request(['c1', 'c2'])])).toBe(false);
    expect(waitingForAnswers([request([], 'closed')])).toBe(false);
  });
});

describe('the DM’s checks', () => {
  let client: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('reads the list again while an answer is outstanding, so a missed roll event still shows up', async () => {
    vi.mocked(listRequests)
      .mockResolvedValueOnce([request(['c1'])])
      .mockResolvedValue([request(['c1', 'c2'])]);
    const { result } = renderHook(() => useCheckRequests('camp'), { wrapper });
    await waitFor(() => expect(result.current.data?.[0].answers).toHaveLength(1));
    await act(() => vi.advanceTimersByTimeAsync(ANSWER_POLL_MS));
    await waitFor(() => expect(result.current.data?.[0].answers).toHaveLength(2));
    // all answered: no more reading
    await act(() => vi.advanceTimersByTimeAsync(ANSWER_POLL_MS * 3));
    expect(listRequests).toHaveBeenCalledTimes(2);
  });
});
