import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import * as combatApi from '../../data/combat';
import CombatHistoryPage from './CombatHistoryPage';

vi.mock('../../data/combat', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/combat')>()),
  listCombats: vi.fn(),
}));
vi.mock('../../hooks/useCampaigns', () => ({ useCampaign: () => ({ data: { name: 'The Drowned Coast' } }) }));

function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/campaigns/c1/combats']}>
        <Routes>
          <Route path="/campaigns/:campaignId/combats" element={<CombatHistoryPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CombatHistoryPage', () => {
  it('lists the combats this member may read, each opening its screen', async () => {
    vi.mocked(combatApi.listCombats).mockResolvedValue([
      {
        id: 'k1',
        name: 'Barrow',
        status: 'ended',
        round: 3,
        startedAt: '2026-12-20T10:00:00Z',
        endedAt: '2026-12-21T12:00:00Z',
        createdAt: '2026-12-20T09:00:00Z',
      },
    ]);
    show();
    const list = await screen.findByRole('list', { name: 'Combats, newest first' });
    expect(within(list).getByRole('listitem')).toHaveTextContent('Barrow: over, 3 rounds, 21 Dec 2026');
    expect(within(list).getByRole('link', { name: 'Barrow' })).toHaveAttribute('href', '/campaigns/c1/combat/k1');
    expect(screen.getByRole('link', { name: 'The Drowned Coast' })).toBeInTheDocument();
  });

  it('says when there are none', async () => {
    vi.mocked(combatApi.listCombats).mockResolvedValue([]);
    show();
    expect(await screen.findByText(/No combats yet/)).toBeInTheDocument();
  });
});
