import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import * as combatApi from '../data/combat';
import { useCombatHistory, useEndSummary } from './useCombatEnd';

vi.mock('../data/combat', async importOriginal => ({
  ...(await importOriginal<typeof import('../data/combat')>()),
  getEndSummary: vi.fn(async () => ({ totalXp: 50 })),
  listCombats: vi.fn(async () => [{ id: 'k1', name: 'Barrow' }]),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

describe('useEndSummary and useCombatHistory', () => {
  it('asks only when there is a combat to sum up', async () => {
    renderHook(() => useEndSummary(null), { wrapper });
    expect(combatApi.getEndSummary).not.toHaveBeenCalled();
    const { result } = renderHook(() => useEndSummary({ campaignId: 'c1', combatId: 'k1', version: 4 }), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual({ totalXp: 50 }));
    expect(combatApi.getEndSummary).toHaveBeenCalledWith({ campaignId: 'c1', combatId: 'k1' });
  });

  it('lists the campaign’s combats', async () => {
    const { result } = renderHook(() => useCombatHistory('c1'), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'k1', name: 'Barrow' }]));
    expect(combatApi.listCombats).toHaveBeenCalledWith('c1');
  });
});
