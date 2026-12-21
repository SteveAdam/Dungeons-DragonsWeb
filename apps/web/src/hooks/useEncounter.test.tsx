import { BRANNOC, BRANNOC_ITEMS } from '@dnd-manager/rules-engine';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useEncounterLibrary, usePartyDangerStats } from './useEncounter';

vi.mock('../data/characters', () => ({
  getCharacter: vi.fn(async (id: string) => ({ id, campaignId: 'c1', ownerId: 'u1', name: 'Brannoc', sheet: BRANNOC })),
}));
vi.mock('./useCampaigns', () => ({
  useCampaign: () => ({ data: { gameSeconds: 0, settings: { itemStatRequirements: true } } }),
}));
vi.mock('./useItems', () => ({
  useItems: () => ({
    data: [
      ...BRANNOC_ITEMS.map(i => ({ ...i, equipped: true, ownerType: 'character', ownerId: 'ch1' })),
      // someone else's gear is not Brannoc's
      { ...BRANNOC_ITEMS[0], id: 'other', equipped: true, ownerType: 'character', ownerId: 'ch2' },
    ],
  }),
}));
vi.mock('./useLibrary', () => ({
  useSrdMonsters: () => ({
    isLoading: false,
    error: null,
    data: [
      {
        id: 'wolf',
        name: 'Wolf',
        size: ['Medium'],
        xp: 50,
        challengeRating: '1/4',
        armourClass: 12,
        hitPoints: 11,
        proficiencyBonus: 2,
        actions: [{ name: 'Bite', description: '' }],
        attacks: [{ name: 'Bite', attackBonus: 4, damage: [{ dice: '1d6 + 2', average: 5, type: 'piercing' }] }],
      },
    ],
  }),
}));
vi.mock('./useCustomContent', () => ({
  useCustomContent: () => ({
    isLoading: false,
    error: null,
    data: [
      {
        id: 'lurker',
        kind: 'monster',
        name: 'Bog Lurker',
        definition: {
          size: ['Large'],
          xp: 450,
          challengeRating: '2',
          armourClass: 14,
          hitPoints: 52,
          actions: [{ name: 'Slam', description: '' }],
          attacks: [{ name: 'Slam', attackBonus: 5, damage: [{ dice: '2d8 + 3' }] }],
        },
      },
      { id: 'spell', kind: 'spell', name: 'Bog Breath', definition: {} },
    ],
  }),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

describe('useEncounterLibrary', () => {
  it('lists SRD and custom monsters by name, with their XP, size and the estimate’s numbers', () => {
    const { result } = renderHook(() => useEncounterLibrary('c1'), { wrapper });
    expect(result.current.entries.map(e => [e.ref, e.name, e.size, e.xp, e.source])).toEqual([
      ['custom:lurker', 'Bog Lurker', 'large', 450, 'Custom'],
      ['srd:wolf', 'Wolf', 'medium', 50, 'SRD'],
    ]);
    expect(result.current.entries[1].stats).toEqual({ hp: 11, ac: 12, attackBonus: 4, damagePerRound: 5.5 });
  });
});

describe('usePartyDangerStats', () => {
  it('reads each character’s sheet with their own gear', async () => {
    const { result } = renderHook(() => usePartyDangerStats('c1', ['ch1']), { wrapper });
    await waitFor(() => expect(result.current.get('ch1')).toBeDefined());
    const stats = result.current.get('ch1')!;
    expect(stats.hp).toBe(BRANNOC.hp.current + BRANNOC.hp.temp);
    expect(stats.damagePerRound).toBeGreaterThan(0);
  });
});
