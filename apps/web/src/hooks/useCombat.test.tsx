import { BRANNOC, BRANNOC_ITEMS } from '@dnd-manager/rules-engine';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as combatApi from '../data/combat';
import { useToasts } from '../state/toasts';
import { CONFLICT_MESSAGE, UNARMED, useCharacterWeapons, useCombatAction, useCombatView } from './useCombat';

vi.mock('../data/combat', async importOriginal => ({
  ...(await importOriginal<typeof import('../data/combat')>()),
  getCombatView: vi.fn(),
  combatAction: vi.fn(),
}));
vi.mock('../data/characters', () => ({
  getCharacter: vi.fn(async (id: string) => ({ id, campaignId: 'c1', ownerId: 'u1', name: 'Brannoc', sheet: BRANNOC })),
}));
vi.mock('./useCampaigns', () => ({
  useCampaign: () => ({ data: { gameSeconds: 0, settings: { itemStatRequirements: true } } }),
}));
vi.mock('./useItems', () => ({
  useItems: () => ({
    data: BRANNOC_ITEMS.map(i => ({ ...i, equipped: true, ownerType: 'character', ownerId: 'ch1' })),
  }),
}));
const heard: ((payload: { combatId: string; version: number }) => void)[] = [];
vi.mock('./useRealtime', () => ({
  useRealtimeEvent: (_type: string, handler: (payload: { combatId: string; version: number }) => void) => {
    heard.push(handler);
  },
}));

const view = (version: number) =>
  ({
    combat: { id: 'k1', version, round: 1, status: 'active', currentCombatantId: null },
    combatants: [],
    log: [],
  }) as unknown as combatApi.CombatView;

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  heard.length = 0;
  vi.mocked(combatApi.getCombatView).mockReset();
  vi.mocked(combatApi.combatAction).mockReset();
});

describe('useCombatView', () => {
  it('refetches when the channel says the combat moved past what is on screen, and only then', async () => {
    vi.mocked(combatApi.getCombatView).mockResolvedValueOnce(view(3)).mockResolvedValueOnce(view(4));
    const { result } = renderHook(() => useCombatView('k1'), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data?.combat.version).toBe(3));
    const latest = () => heard[heard.length - 1];
    act(() => latest()({ combatId: 'other', version: 9 }));
    act(() => latest()({ combatId: 'k1', version: 3 }));
    expect(combatApi.getCombatView).toHaveBeenCalledTimes(1);
    act(() => latest()({ combatId: 'k1', version: 4 }));
    await waitFor(() => expect(result.current.data?.combat.version).toBe(4));
    expect(combatApi.getCombatView).toHaveBeenCalledTimes(2);
  });
});

describe('useCombatAction', () => {
  it('a conflict refetches and tells the player the table moved on', async () => {
    vi.mocked(combatApi.getCombatView).mockResolvedValue(view(3));
    vi.mocked(combatApi.combatAction).mockRejectedValueOnce(new combatApi.CombatConflict());
    const push = vi.spyOn(useToasts.getState(), 'push');
    const w = wrapper();
    const { result } = renderHook(
      () => {
        const v = useCombatView('k1');
        return { v, act: useCombatAction('c1', v.data) };
      },
      { wrapper: w },
    );
    await waitFor(() => expect(result.current.v.data).toBeDefined());
    await act(async () => {
      await result.current.act.mutateAsync({ action: 'next_turn' }).catch(() => {});
    });
    expect(combatApi.combatAction).toHaveBeenCalledWith(view(3), 'c1', 'next_turn', undefined);
    expect(push).toHaveBeenCalledWith(CONFLICT_MESSAGE);
    await waitFor(() => expect(combatApi.getCombatView).toHaveBeenCalledTimes(2));
  });
});

describe('useCharacterWeapons', () => {
  it('lists the usable weapons from the sheet, then Unarmed Strike', async () => {
    const { result } = renderHook(() => useCharacterWeapons('c1', 'ch1'), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.length).toBeGreaterThan(1));
    expect(result.current[result.current.length - 1]).toEqual(UNARMED);
    expect(result.current.map(w => w.name)).toContain('Longsword +1');
  });

  it('no character: Unarmed Strike only', () => {
    const { result } = renderHook(() => useCharacterWeapons('c1', null), { wrapper: wrapper() });
    expect(result.current).toEqual([UNARMED]);
  });
});
